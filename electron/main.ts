import { app, BrowserWindow, protocol } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import type { AppContext } from "./context";
import { COVER_EXTS, moveCover } from "./covers";
import { registerBackupIpc } from "./ipc/backup";
import { registerGamesIpc } from "./ipc/games";
import { registerLibraryIpc } from "./ipc/library";
import { registerMetadataIpc } from "./ipc/metadata";
import { registerSettingsIpc } from "./ipc/settings";
import { PlaytimeTracker } from "./playtime";
import { registerProtocol } from "./protocols";
import { scanLibraryCached } from "./scan";
import { loadStore, mergeStoreWithRelinks, saveStore } from "./store";
import type { Game, ScanCache, SkippedFolder, State, Store } from "./types";

const isDev = !app.isPackaged && process.env.NODE_ENV === "development";
let win: BrowserWindow | null = null;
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

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: "Erogo! Launcher",
    backgroundColor: "#12121a",
    autoHideMenuBar: true,
    // Packaged builds take the icon from the exe; dev needs it passed explicitly.
    icon: path.join(__dirname, "../build/icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) win.loadURL("http://localhost:5173");
  else win.loadURL("app://local/index.html");

  // Surface renderer errors instead of a silent blank window.
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`Renderer failed to load ${url}: ${code} ${desc}`);
  });
  win.webContents.on("console-message", (_e, level, message) => {
    if (level >= 3) console.error(`[renderer] ${message}`);
  });
}

async function persist() {
  await saveStore(storePath, store);
}

const playtime = new PlaytimeTracker({
  onFlush: async (gameId, addedSeconds) => {
    const game = store.games.find((g) => g.id === gameId);
    if (!game || addedSeconds <= 0) return;
    game.playtimeSeconds = (game.playtimeSeconds ?? 0) + addedSeconds;
    await persist();
    if (win && !win.isDestroyed()) {
      win.webContents.send("library:updated", { settings: store.settings, games: store.games });
    }
  },
  onChange: (active) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send("playtime:active", active);
    }
  },
});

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
};

function registerIpc() {
  registerLibraryIpc(ctx);
  registerGamesIpc(ctx);
  registerSettingsIpc(ctx);
  registerMetadataIpc(ctx);
  registerBackupIpc(ctx);
}

app.whenReady().then(async () => {
  storePath = path.join(app.getPath("userData"), "library.json");
  store = await loadStore(storePath);
  registerProtocol(ctx);
  registerIpc();
  createWindow();

  // Every launch: notice games added or removed on disk without the user
  // pressing Rescan. Runs after first paint, and stays quiet unless something
  // actually changed. The first-run case (empty library) reports everything.
  win?.webContents.once("did-finish-load", async () => {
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

let quitting = false;
app.on("before-quit", (e) => {
  if (quitting || playtime.activeCount() === 0) return;
  e.preventDefault();
  quitting = true;
  void playtime.flushAll().finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
