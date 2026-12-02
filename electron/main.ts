import { app, BrowserWindow, Menu, nativeImage, protocol, Tray } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import { storeVndb, type AppContext } from "./context";
import { COVER_EXTS, moveCover } from "./covers";
import { buildDiscordActivity, DEFAULT_DISCORD_CLIENT_ID, DiscordRpcClient, isExplicitForDiscord } from "./discord";
import { registerBackupIpc } from "./ipc/backup";
import { registerGamesIpc } from "./ipc/games";
import { registerLibraryIpc } from "./ipc/library";
import { registerMetadataIpc } from "./ipc/metadata";
import { registerSettingsIpc } from "./ipc/settings";
import { registerUpdaterIpc } from "./ipc/updater";
import { listWindowsProcessPaths, matchRunningGames, PlaytimeTracker, recordDailyPlaytime } from "./playtime";
import { registerProtocol } from "./protocols";
import { scanLibraryCached } from "./scan";
import { loadStore, mergeStoreWithRelinks, saveStore } from "./store";
import type { Game, ScanCache, SkippedFolder, State, Store } from "./types";
import { isPortableBuild, UpdaterService } from "./updater";
import { lookupById } from "./vndb";

const isDev = !app.isPackaged && process.env.NODE_ENV === "development";
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let flushingOnQuit = false;
let storePath = "";
/** Cover images live beside the store, named after the game id. */
const coversDirOf = () => path.join(path.dirname(storePath), "covers");
let store: Store = { settings: { libraryRoots: [] }, games: [] };

// The product name changed to "Erogo! Launcher", which would move userData and
// orphan the existing library.json and covers. Keep reading the old folder.
const LEGACY_USER_DATA = "eroge-launcher";
if (app.getPath("userData").split(/[\\/]/).pop() !== LEGACY_USER_DATA) {
  try {
    app.setPath("userData", path.join(app.getPath("appData"), LEGACY_USER_DATA));
  } catch {
    /* keep the default if the legacy folder cannot be used */
  }
}

// Must run before app is ready: the built UI is served over a real origin
// (app://local) because ES modules under file:// are blocked by CORS and fail
// silently with a blank window.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // Both need "standard" so the renderer can load them as plain img src.
  { scheme: "game-cover", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: "game-thumb", privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: "app-bg", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const THEME_BG: Record<string, string> = {
  rose: "#0e0e14",
  sakura: "#130f18",
  ocean: "#0b1019",
  emerald: "#0c1310",
  amber: "#120f0c",
  oled: "#000000",
  light: "#f4f3f7",
  cyberpunk: "#0b0914",
  crimson: "#110a0c",
  lavender: "#14121d",
  nord: "#1b2029",
  dracula: "#161722",
  matcha: "#111510",
  sunset: "#160e14",
  cream: "#f5efe6",
};

function createWindow() {
  const theme = store.settings.theme ?? "rose";
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: "Erogo! Launcher",
    backgroundColor: THEME_BG[theme] ?? "#0e0e14",
    autoHideMenuBar: true,
    // Packaged builds take the icon from the exe; dev needs it passed explicitly.
    icon: path.join(__dirname, "../build/icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const qs = `?theme=${encodeURIComponent(theme)}`;
  if (isDev) win.loadURL(`http://localhost:5173/${qs}`);
  else win.loadURL(`app://local/index.html${qs}`);

  // Surface renderer errors instead of a silent blank window.
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`Renderer failed to load ${url}: ${code} ${desc}`);
  });
  win.webContents.on("console-message", (_e, level, message) => {
    if (level >= 3) console.error(`[renderer] ${message}`);
  });
  win.on("close", (e) => {
    if (!quitting && playtime.activeCount() > 0) {
      e.preventDefault();
      hideToTray();
    }
  });
}

function destroyTray(): void {
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
  }
  tray = null;
}

function updateTrayTooltip(): void {
  if (!tray || tray.isDestroyed()) return;
  const active = playtime.activeSessions();
  const latest = Object.entries(active).sort((a, b) => b[1] - a[1])[0];
  const game = latest ? store.games.find((g) => g.id === latest[0]) : undefined;
  tray.setToolTip(game ? `Erogo! Launcher — Playing ${game.title}` : "Erogo! Launcher");
}

function showMainWindow(): void {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  destroyTray();
}

function hideToTray(): void {
  if (!tray || tray.isDestroyed()) {
    const icoPath = path.join(__dirname, "../build/icon.ico");
    const pngPath = path.join(__dirname, "../build/icon.png");
    const icon = nativeImage.createFromPath(existsSync(icoPath) ? icoPath : pngPath);
    tray = new Tray(icon);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Open Erogo! Launcher", click: showMainWindow },
        { type: "separator" },
        {
          label: "Quit",
          click: () => {
            quitting = true;
            destroyTray();
            app.quit();
          },
        },
      ]),
    );
    tray.on("click", showMainWindow);
    tray.on("double-click", showMainWindow);
  }
  updateTrayTooltip();
  win?.hide();
}

async function persist() {
  await saveStore(storePath, store);
}

const discord = new DiscordRpcClient({
  onStatusChange: (status) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send("discord:status", status);
    }
  },
});

const updater = new UpdaterService({
  currentVersion: app.getVersion(),
  isPackaged: app.isPackaged,
  portable: isPortableBuild(),
  onStatusChange: (status) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send("updater:status", status);
    }
  },
  prepareQuitForInstall: async () => {
    quitting = true;
    destroyTray();
    if (!flushingOnQuit && playtime.activeCount() > 0) {
      flushingOnQuit = true;
      await playtime.flushAll();
    }
  },
});

const coverBackfillTried = new Set<string>();

function syncDiscordRpc(): void {
  discord.configure({
    enabled: Boolean(store.settings.discordRpcEnabled),
    clientId: store.settings.discordRpcClientId?.trim() || DEFAULT_DISCORD_CLIENT_ID,
  });
  const active = playtime.activeSessions();
  const latest = Object.entries(active).sort((a, b) => b[1] - a[1])[0];
  if (!latest) {
    discord.setActivity(null);
    return;
  }
  const [gameId, startedAt] = latest;
  const game = store.games.find((g) => g.id === gameId);
  if (!game) {
    discord.setActivity(null);
    return;
  }
  const hide18Plus = store.settings.discordRpcHide18Plus !== false;
  discord.setActivity(buildDiscordActivity(game, startedAt, hide18Plus));

  if (
    store.settings.discordRpcEnabled &&
    !(hide18Plus && isExplicitForDiscord(game)) &&
    !game.vndb?.coverUrl &&
    game.vndbId &&
    !coverBackfillTried.has(game.id)
  ) {
    coverBackfillTried.add(game.id);
    void lookupById(game.vndbId)
      .then(async (match) => {
        if (!match?.coverUrl) return;
        const current = store.games.find((g) => g.id === game.id);
        if (!current) return;
        if (current.vndb) current.vndb.coverUrl = match.coverUrl;
        else storeVndb(current, match);
        await persist();
        syncDiscordRpc();
      })
      .catch(() => {});
  }
}

const playtime = new PlaytimeTracker({
  onFlush: async (gameId, addedSeconds) => {
    const game = store.games.find((g) => g.id === gameId);
    if (!game || addedSeconds <= 0) return;
    game.playtimeSeconds = (game.playtimeSeconds ?? 0) + addedSeconds;
    recordDailyPlaytime(game, addedSeconds);
    await persist();
    if (win && !win.isDestroyed()) {
      win.webContents.send("library:updated", { settings: store.settings, games: store.games });
    }
  },
  onChange: (active) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send("playtime:active", active);
    }
    syncDiscordRpc();
    updateTrayTooltip();
  },
});

let externalPollTimer: ReturnType<typeof setInterval> | null = null;
let externalPolling = false;

async function scanRunningGames(): Promise<void> {
  if (externalPolling || store.settings.autoDetectRunningGames === false || store.games.length === 0) return;
  externalPolling = true;
  try {
    const running = await listWindowsProcessPaths();
    if (!running) return;
    const matches = matchRunningGames(running, store.games);
    let changed = false;
    for (const { gameId, exePath } of matches) {
      if (playtime.attachExternal(gameId, exePath)) {
        const game = store.games.find((g) => g.id === gameId);
        if (game) {
          game.lastPlayed = Date.now();
          game.playCount = (game.playCount ?? 0) + 1;
          changed = true;
        }
      }
    }
    if (changed) {
      await persist();
      if (win && !win.isDestroyed()) {
        win.webContents.send("library:updated", statePayload());
      }
    }
  } finally {
    externalPolling = false;
  }
}

function syncAutoDetect(): void {
  if (store.settings.autoDetectRunningGames === false) {
    if (externalPollTimer) {
      clearInterval(externalPollTimer);
      externalPollTimer = null;
    }
    return;
  }
  if (!externalPollTimer) {
    externalPollTimer = setInterval(() => void scanRunningGames(), 15_000);
    externalPollTimer.unref?.();
  }
  void scanRunningGames();
}

async function rescan(force = false): Promise<{ games: Game[]; added: Game[] }> {
  const roots = store.settings.libraryRoots;
  if (roots.length === 0) {
    store.offlineRoots = [];
    store.skippedFolders = [];
    return { games: [], added: [] };
  }

  let scanned: Game[];
  let cache: ScanCache | null = store.settings.scanCache ?? null;
  let offlineRoots: string[] = [];
  let skipped: SkippedFolder[] = [];
  try {
    const result = await scanLibraryCached(roots, store.settings.scanCache ?? null, {
      rootModes: store.settings.rootModes,
      ignoredFolders: store.settings.ignoredFolders,
      force,
    });
    scanned = result.games;
    cache = result.cache;
    offlineRoots = result.offlineRoots;
    skipped = result.skipped;
  } catch (err) {
    // A root vanished or is unreadable. Keep the library exactly as it was;
    // silently persisting an empty root would drop every game in it.
    console.error("Rescan aborted:", err);
    throw err;
  }

  const before = new Set(store.games.map((g) => g.id));

  // Manually added games are not on disk-in-a-root, so the scan never returns
  // them. Carry them over or a rescan would silently delete them.
  const manual = store.games.filter((g) => g.rel.startsWith("Manual/") && existsSync(g.exe));

  const archived = store.archivedGames ?? [];
  const { games: merged, relinks } = mergeStoreWithRelinks(
    [...scanned, ...manual],
    [...store.games, ...archived],
  );
  for (const { fromId, toId } of relinks) {
    await moveCover(coversDirOf(), fromId, toId);
  }
  const restoredIds = new Set(merged.map((g) => g.id));
  for (const r of relinks) restoredIds.add(r.fromId);
  if (archived.length > 0) {
    store.archivedGames = archived.filter((g) => !restoredIds.has(g.id));
  }

  const next = merged.map((g) => {
    const hasFile = COVER_EXTS.some((ext) =>
      existsSync(path.join(coversDirOf(), `${g.id}${ext}`)),
    );
    return { ...g, cover: g.cover || hasFile ? `game-cover://${g.id}` : null };
  });

  const sameCount = next.length === store.games.length;
  const added = sameCount ? [] : next.filter((g) => !before.has(g.id));

  store.games = next;
  store.offlineRoots = offlineRoots;
  store.skippedFolders = skipped;
  store.settings.scanCache = cache;
  store.settings.lastScan = Date.now();
  await persist();
  return { games: store.games, added };
}

function statePayload(): State {
  return {
    settings: store.settings,
    games: store.games,
    offlineRoots: store.offlineRoots ?? [],
    skippedFolders: store.skippedFolders ?? [],
  };
}

const ctx: AppContext = {
  getStore: () => store,
  setStore: (next) => {
    store = next;
  },
  persist,
  getWin: () => win,
  getStorePath: () => storePath,
  getCoversDir: coversDirOf,
  statePayload,
  rescan,
  playtime,
  syncDiscordRpc,
  getDiscordStatus: () => discord.getStatus(),
  syncAutoDetect,
  getUpdateStatus: () => updater.getStatus(),
  checkForUpdates: (manual) => updater.checkForUpdates(manual),
  downloadUpdate: () => updater.downloadUpdate(),
  installUpdate: () => updater.installUpdate(),
};

function registerIpc() {
  registerLibraryIpc(ctx);
  registerGamesIpc(ctx);
  registerSettingsIpc(ctx);
  registerMetadataIpc(ctx);
  registerBackupIpc(ctx);
  registerUpdaterIpc(ctx);
}

app.whenReady().then(async () => {
  storePath = path.join(app.getPath("userData"), "library.json");
  store = await loadStore(storePath);
  syncDiscordRpc();
  syncAutoDetect();
  registerProtocol(ctx);
  registerIpc();
  createWindow();

  // Every launch: notice games added or removed on disk without the user
  // pressing Rescan. Runs after first paint, and stays quiet unless something
  // actually changed. The first-run case (empty library) reports everything.
  win?.webContents.once("did-finish-load", async () => {
    if (app.isPackaged && store.settings.autoCheckUpdates !== false) {
      const timer = setTimeout(() => {
        void updater.checkForUpdates(false);
      }, 4000);
      timer.unref?.();
    }
    if (store.settings.libraryRoots.length === 0) return;
    const fresh = store.games.length === 0;
    try {
      const { added } = await rescan();
      win?.webContents.send("library:updated", statePayload());
      if (added.length > 0 && !fresh) {
        win?.webContents.send("library:added", added.map((g) => g.title));
      }
    } catch {
      // An unreadable root must not block startup; the library stays as loaded.
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", (e) => {
  quitting = true;
  destroyTray();
  if (externalPollTimer) {
    clearInterval(externalPollTimer);
    externalPollTimer = null;
  }
  discord.destroy();
  if (flushingOnQuit || playtime.activeCount() === 0) return;
  e.preventDefault();
  flushingOnQuit = true;
  void playtime.flushAll().finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
