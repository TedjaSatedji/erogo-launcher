import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from "electron";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  scanLibraryCached,
  stableId,
  type Game,
  type RootScanMode,
  type ScanCache,
  type SkippedFolder,
  type VndbDetails,
} from "./scan";
import { hasUserMetadata, loadStore, mergeStoreWithRelinks, saveStore, type Store } from "./store";
import { findJapaneseProfile, findLocaleEmulator, findPortableLocaleEmulator, launchWithLocale } from "./locale";
import { CONFIDENT, lookupById, lookupGame, searchVndb, fetchRoutes, type VndbMatch } from "./vndb";
import { backfillDetails } from "./backfill";
import { planRename, sanitizeFolderName, type RenamePlan } from "./rename";
import { PlaytimeTracker } from "./playtime";

const isDev = !app.isPackaged && process.env.NODE_ENV === "development";
let win: BrowserWindow | null = null;
let storePath = "";
/** Cover images live beside the store, named after the game id. */
const coversDirOf = () => path.join(path.dirname(storePath), "covers");
let store: Store = { settings: { libraryRoots: [] }, games: [] };
/** Set while a backfill pass runs, so quitting or a second click stops it. */
let stopBackfill: (() => void) | null = null;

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

/** Copies a VNDB match onto the game record for the detail panel. */
function storeVndb(game: Game, match: VndbMatch): void {
  game.vndbId = match.id;
  const details: VndbDetails = {
    title: match.title,
    alttitle: match.alttitle,
    released: match.released,
    developer: match.developer,
    rating: match.rating,
    votecount: match.votecount,
    lengthMinutes: match.lengthMinutes,
    description: match.description,
    tags: match.tags,
  };
  game.vndb = details;
}

/**
 * The game's top-level folder, derived from the exe path so it stays correct
 * even if a library root was moved. The exe sits inside the game folder.
 */
function findGameDir(game: Game): string | null {
  if (!existsSync(game.exe)) return null;
  // curDir is <root>/<category>/<game>; the exe may be nested below it.
  let dir = path.dirname(game.exe);
  const gameName = game.folder;
  while (path.basename(dir) !== gameName) {
    const parent = path.dirname(dir);
    if (parent === dir) return null; // walked to the drive root without a match
    dir = parent;
  }
  return dir;
}

/**
 * A rename changes the game id, and covers are named by id, so carry the file
 * across or the artwork is orphaned.
 */
async function moveCover(dir: string, fromId: string, toId: string): Promise<void> {
  if (fromId === toId) return;
  for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
    const from = path.join(dir, `${fromId}${ext}`);
    if (!existsSync(from)) continue;
    try {
      await fs.rename(from, path.join(dir, `${toId}${ext}`));
    } catch {
      /* a missing cover is cosmetic; never block the rename */
    }
  }
}

/** Downloads a VNDB cover into the local covers dir (offline-friendly, no hotlinks). */async function saveCover(coversDir: string, gameId: string, url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const buf = new Uint8Array(await res.arrayBuffer());
    // Refuse cached art only when it is too small to be useful.
    if (!isUsableCover(buf)) return false;
    const ext = url.toLowerCase().endsWith(".png") ? ".png" : ".jpg";
    // Drop any other-format copy so the newest-wins lookup cannot show a stale cover.
    for (const other of [".png", ".jpg", ".jpeg", ".webp"]) {
      if (other === ext) continue;
      await fs.rm(path.join(coversDir, `${gameId}${other}`), { force: true });
    }
    await fs.writeFile(path.join(coversDir, `${gameId}${ext}`), buf);
    return true;
  } catch {
    return false;
  }
}

/** Reads JPEG/PNG dimensions and rejects only covers too small to fill a box. */
export function isUsableCover(buf: Uint8Array): boolean {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let w = 0;
  let h = 0;

  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 8) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        h = b.readUInt16BE(i + 5);
        w = b.readUInt16BE(i + 7);
        break;
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  } else if (b.slice(0, 8).toString("hex") === "89504e470d0a1a0a") {
    w = b.readUInt32BE(16);
    h = b.readUInt32BE(20);
  }

  if (!w || !h) return true; // unknown format: let the CSS crop it rather than drop it
  // Landscape art is fine (the box crops it); only tiny images are useless.
  return w >= 150;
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
  // Identified by the exe living outside any library root, not by its category:
  // the user may have reassigned it to another category.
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
    // A cover file on disk survives rescans even if the library entry did not,
    // so detect it rather than waiting for another metadata fetch.
    const hasFile = [".png", ".jpg", ".jpeg", ".webp"].some((ext) =>
      existsSync(path.join(path.dirname(storePath), "covers", `${g.id}${ext}`)),
    );
    return { ...g, cover: g.cover || hasFile ? `game-cover://${g.id}` : null };
  });

  // Same count with different ids is a rename, not a new game: stay quiet.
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

function statePayload() {
  return {
    settings: store.settings,
    games: store.games,
    offlineRoots: store.offlineRoots ?? [],
    skippedFolders: store.skippedFolders ?? [],
  };
}

function registerIpc() {
  ipcMain.handle("state:get", () => statePayload());

  ipcMain.handle("library:add-root", async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Add a library folder",
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const root = res.filePaths[0];
    if (!store.settings.libraryRoots.includes(root)) {
      store.settings.libraryRoots.push(root);
    }
    await persist();
    const { added } = await rescan();
    return { ...statePayload(), addedCount: added.length, addedRoot: root };
  });

  ipcMain.handle("library:remove-root", async (_e, root: string) => {
    store.settings.libraryRoots = store.settings.libraryRoots.filter((r) => r !== root);
    if (store.settings.rootModes) delete store.settings.rootModes[root];
    // Drop games that only that root provided, so the UI matches the folder list.
    // The cache for the removed root is dropped with it, forcing a fresh walk if re-added.
    if (store.settings.scanCache) delete store.settings.scanCache.roots[root];
    const archiveRemoved = (dropped: Game[]) => {
      const byId = new Map((store.archivedGames ?? []).map((g) => [g.id, g]));
      for (const g of dropped) {
        if (hasUserMetadata(g)) byId.set(g.id, g);
      }
      store.archivedGames = [...byId.values()];
    };
    if (store.settings.libraryRoots.length === 0) {
      const dropped = store.games.filter((g) => !g.rel.startsWith("Manual/"));
      archiveRemoved(dropped);
      store.games = store.games.filter((g) => g.rel.startsWith("Manual/"));
      store.offlineRoots = [];
      store.skippedFolders = [];
    } else {
      try {
        const result = await scanLibraryCached(
          store.settings.libraryRoots,
          store.settings.scanCache ?? null,
          { rootModes: store.settings.rootModes, ignoredFolders: store.settings.ignoredFolders },
        );
        const still = new Set(result.games.map((g) => g.id));
        const dropped = store.games.filter((g) => !g.rel.startsWith("Manual/") && !still.has(g.id));
        archiveRemoved(dropped);
        store.games = store.games.filter((g) => g.rel.startsWith("Manual/") || still.has(g.id));
        store.settings.scanCache = result.cache;
        store.offlineRoots = result.offlineRoots;
        store.skippedFolders = result.skipped;
      } catch (err) {
        // Another root is unreadable; do not guess which games to drop.
        console.error("Cannot list remaining roots:", err);
      }
    }
    await persist();
    return statePayload();
  });

  ipcMain.handle("library:set-root-mode", async (_e, root: string, mode: RootScanMode) => {
    store.settings.rootModes = store.settings.rootModes ?? {};
    store.settings.rootModes[root] = mode;
    await persist();
    await rescan(true);
    return statePayload();
  });

  ipcMain.handle("library:ignore-folder", async (_e, folderPath: string) => {
    const ignored = store.settings.ignoredFolders ?? [];
    if (!ignored.some((p) => p.toLowerCase() === folderPath.toLowerCase())) {
      ignored.push(folderPath);
    }
    store.settings.ignoredFolders = ignored;
    store.skippedFolders = (store.skippedFolders ?? []).filter(
      (s) => s.path.toLowerCase() !== folderPath.toLowerCase(),
    );
    await persist();
    return statePayload();
  });

  ipcMain.handle("library:add-skipped-exe", async (_e, folderPath: string, parentFolder: string) => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Pick the game executable",
      defaultPath: folderPath,
      properties: ["openFile"],
      filters: [{ name: "Launchables", extensions: ["exe", "lnk", "bat", "cmd", "html", "htm"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const exe = res.filePaths[0];
    const workdir = path.dirname(exe);
    const folder = path.basename(folderPath);
    const id = createHash("sha1").update(`manual:${exe.toLowerCase()}`).digest("hex").slice(0, 12);
    if (!store.games.some((g) => g.id === id)) {
      store.games.push({
        id,
        title: path.basename(folderPath),
        exe,
        workdir,
        exeSource: "custom",
        parentFolder: parentFolder || "Manual",
        category: parentFolder || "Manual",
        categorySource: "custom",
        folder,
        rel: `Manual/${folder}`,
      });
    }
    store.skippedFolders = (store.skippedFolders ?? []).filter(
      (s) => s.path.toLowerCase() !== folderPath.toLowerCase(),
    );
    await persist();
    return statePayload();
  });

  ipcMain.handle("library:rescan", async (_e, force?: boolean) => {
    const { added } = await rescan(Boolean(force));
    return { added, ...statePayload() };
  });

  ipcMain.handle("game:launch", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return { ok: false, error: "Game not found" };
    try {
      await fs.access(game.exe);
    } catch {
      return { ok: false, error: `Missing exe: ${game.exe}` };
    }

    if (game.useLocale) {
      const leProc = findLocaleEmulator(store.settings.localeEmulatorPath);
      if (!leProc) {
        return {
          ok: false,
          error: "Locale Emulator not found. Set its path in Settings.",
        };
      }
      const profile = await findJapaneseProfile(leProc);
      if (!profile) {
        return {
          ok: false,
          error: "No Japanese profile found in LEConfig.xml. Open Locale Emulator once and create one.",
        };
      }
      const res = launchWithLocale(leProc, game.exe, game.workdir, profile.guid);
      if (!res.ok) return { ok: false, error: res.error };
      playtime.track(game.id, game.exe);
    } else if (/\.(lnk|html?)$/i.test(game.exe)) {
      const err = await shell.openPath(game.exe);
      if (err) return { ok: false, error: err };
    } else if (/\.(bat|cmd)$/i.test(game.exe)) {
      const child = spawn(game.exe, [], {
        cwd: game.workdir,
        detached: true,
        stdio: "ignore",
        shell: true,
      });
      child.unref();
      playtime.track(game.id, game.exe, child);
    } else {
      // cwd must be the exe folder: VNs load assets relative to it.
      const child = spawn(game.exe, [], {
        cwd: game.workdir,
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      playtime.track(game.id, game.exe, child);
    }

    game.lastPlayed = Date.now();
    game.playCount = (game.playCount ?? 0) + 1;
    await persist();
    return { ok: true };
  });

  ipcMain.handle("game:set-locale", async (_e, id: string, useLocale: boolean) => {
    const game = store.games.find((g) => g.id === id);
    if (game) {
      game.useLocale = useLocale;
      await persist();
    }
    return game?.useLocale ?? false;
  });

  /** Tile width is a UI preference; clamped so a bad value cannot break the grid. */
  ipcMain.handle("settings:set-tile-size", async (_e, size: number) => {
    const clamped = Math.min(320, Math.max(110, Math.round(size)));
    store.settings.tileSize = clamped;
    await persist();
    return clamped;
  });

  ipcMain.handle("settings:set-detail-width", async (_e, width: number) => {
    const clamped = Math.min(560, Math.max(300, Math.round(width)));
    store.settings.detailWidth = clamped;
    await persist();
    return clamped;
  });

  ipcMain.handle("settings:set-touch-mode", async (_e, on: boolean) => {
    store.settings.touchMode = Boolean(on);
    await persist();
    return store.settings.touchMode;
  });

  ipcMain.handle("settings:set-theme", async (_e, theme: string) => {
    store.settings.theme = typeof theme === "string" && theme.trim() ? theme.trim() : "rose";
    await persist();
    return store.settings.theme;
  });

  ipcMain.handle("settings:set-background-mode", async (_e, mode: string) => {
    if (mode === "none" || mode === "dynamic" || mode === "static") {
      store.settings.backgroundMode = mode;
      await persist();
    }
    return store.settings.backgroundMode ?? "none";
  });

  ipcMain.handle("playtime:get-active", () => playtime.activeSessions());

  ipcMain.handle("settings:set-background-blur", async (_e, blur: number) => {
    const clamped = Math.min(40, Math.max(0, Math.round(blur)));
    store.settings.backgroundBlur = clamped;
    await persist();
    return clamped;
  });

  ipcMain.handle("settings:set-background-opacity", async (_e, opacity: number) => {
    const clamped = Math.min(85, Math.max(10, Math.round(opacity)));
    store.settings.backgroundOpacity = clamped;
    await persist();
    return clamped;
  });

  ipcMain.handle("game:set-status", async (_e, id: string, status: string | null) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return null;
    const valid = status === "playing" || status === "completed" || status === "on_hold" || status === "dropped";
    game.status = valid ? status : null;
    await persist();
    return game.status;
  });

  ipcMain.handle("game:set-rating", async (_e, id: string, rating: number | null) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return null;
    game.personalRating =
      typeof rating === "number" && rating >= 1 && rating <= 10 ? Math.round(rating) : null;
    await persist();
    return game.personalRating;
  });

  ipcMain.handle("game:set-notes", async (_e, id: string, notes: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return "";
    game.notes = typeof notes === "string" ? notes : "";
    await persist();
    return game.notes;
  });

  ipcMain.handle("game:pick-save", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return null;
    const res = await dialog.showOpenDialog(win!, {
      title: `Select save folder for ${game.title}`,
      defaultPath: game.savePath && existsSync(game.savePath) ? game.savePath : game.workdir,
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    game.savePath = res.filePaths[0];
    await persist();
    return game.savePath;
  });

  ipcMain.handle("game:open-save", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game?.savePath || !existsSync(game.savePath)) return { ok: false, error: "Save folder not found" };
    const err = await shell.openPath(game.savePath);
    return err ? { ok: false, error: err } : { ok: true };
  });

  ipcMain.handle("game:backup-save", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game?.savePath || !existsSync(game.savePath)) return { ok: false, error: "Save folder not found" };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const safeName = sanitizeFolderName(game.title) || game.id;
    const dest = path.join(path.dirname(storePath), "save-backups", `${safeName}-${stamp}`);
    try {
      await fs.cp(game.savePath, dest, { recursive: true });
      return { ok: true, dest };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle("backup:export", async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Choose folder to save library backup",
      properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const dest = path.join(res.filePaths[0], `Erogo-Backup-${stamp}`);
    const dataDir = path.dirname(storePath);
    try {
      await fs.mkdir(dest, { recursive: true });
      await persist();
      await fs.copyFile(storePath, path.join(dest, "library.json"));
      for (const sub of ["covers", "save-backups"]) {
        const srcSub = path.join(dataDir, sub);
        if (existsSync(srcSub)) {
          await fs.cp(srcSub, path.join(dest, sub), { recursive: true });
        }
      }
      return { ok: true, dest };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle("backup:import", async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Select an Erogo-Backup folder",
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const srcLib = path.join(src, "library.json");
    if (!existsSync(srcLib)) {
      return { ok: false, error: "Selected folder does not contain library.json" };
    }
    const dataDir = path.dirname(storePath);
    try {
      await fs.copyFile(srcLib, storePath);
      for (const sub of ["covers", "save-backups"]) {
        const srcSub = path.join(src, sub);
        if (existsSync(srcSub)) {
          await fs.cp(srcSub, path.join(dataDir, sub), { recursive: true });
        }
      }
      store = await loadStore(storePath);
      return { ok: true, state: { settings: store.settings, games: store.games } };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle("settings:choose-background", async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Choose background image",
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const ext = path.extname(src).toLowerCase() || ".png";
    const bgDir = path.dirname(storePath);
    for (const oldExt of [".png", ".jpg", ".jpeg", ".webp"]) {
      await fs.rm(path.join(bgDir, `background${oldExt}`), { force: true });
    }
    await fs.copyFile(src, path.join(bgDir, `background${ext}`));
    store.settings.backgroundImage = `app-bg://custom?t=${Date.now()}`;
    store.settings.backgroundMode = "static";
    await persist();
    return { settings: store.settings };
  });

  /** Sidebar order, as a list of category names. Names not listed sort last, alphabetically. */
  ipcMain.handle("settings:set-category-order", async (_e, order: string[]) => {
    if (!Array.isArray(order)) return store.settings.categoryOrder ?? [];
    store.settings.categoryOrder = order.filter((c) => typeof c === "string" && c.trim());
    await persist();
    return store.settings.categoryOrder;
  });

  /** Grid sort, persisted like the sidebar order so it survives restarts. */
  ipcMain.handle("settings:set-sort", async (_e, sortBy: string) => {
    store.settings.sortBy = typeof sortBy === "string" ? sortBy : "title";
    await persist();
    return store.settings.sortBy;
  });

  /** Assigns a browsable category. Flips the source so rescans leave it alone. */
  ipcMain.handle("game:set-category", async (_e, id: string, name: string) => {
    const game = store.games.find((g) => g.id === id);
    const clean = name.trim();
    if (game && clean) {
      game.category = clean;
      game.categorySource = "custom";
      await persist();
    }
    return { games: store.games };
  });

  /** Returns a game to the category implied by its folder. */
  ipcMain.handle("game:reset-category", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (game) {
      game.category = game.parentFolder;
      game.categorySource = "folder";
      await persist();
    }
    return { games: store.games };
  });

  /** Custom categories with no games yet; otherwise they would vanish. */
  ipcMain.handle("category:create", async (_e, name: string) => {
    const clean = name.trim();
    if (!clean) return { ok: false, error: "Name is empty" };
    const list = store.settings.extraCategories ?? [];
    if (!list.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      store.settings.extraCategories = [...list, clean];
      await persist();
    }
    return { ok: true, settings: store.settings };
  });

  ipcMain.handle("category:delete", async (_e, name: string) => {
    store.settings.extraCategories = (store.settings.extraCategories ?? []).filter((c) => c !== name);
    await persist();
    return { settings: store.settings };
  });

  /** Keeps a game off the Continue playing shelf; the grid still lists it. */
  ipcMain.handle("game:set-recent", async (_e, id: string, hide: boolean) => {
    const game = store.games.find((g) => g.id === id);
    if (game) {
      game.hideFromRecent = Boolean(hide);
      await persist();
    }
    return { games: store.games };
  });

  /** Replaces a game's route checklist wholesale; the renderer owns the list. */
  ipcMain.handle(
    "game:set-routes",
    async (_e, id: string, routes: { name: string; done: boolean }[]) => {
      const game = store.games.find((g) => g.id === id);
      // A hand-written list is untrusted input: keep only well-formed entries.
      const clean = (Array.isArray(routes) ? routes : [])
        .filter((r) => r && typeof r.name === "string" && r.name.trim())
        .map((r) => ({ name: r.name.trim().slice(0, 60), done: Boolean(r.done) }));
      if (game) {
        game.routes = clean;
        await persist();
      }
      return { games: store.games };
    },
  );

  /** Best-effort VNDB scrape; merges into the list without touching ticked routes. */
  ipcMain.handle("game:guess-routes", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game?.vndbId) return { games: store.games, found: 0 };
    const found = await fetchRoutes(game.vndbId);
    const have = new Set((game.routes ?? []).map((r) => r.name.toLowerCase()));
    const fresh = found.filter((name) => !have.has(name.toLowerCase()));
    // Appended, never replaced: existing names keep their done state.
    game.routes = [...(game.routes ?? []), ...fresh.map((name) => ({ name, done: false }))];
    await persist();
    return { games: store.games, found: fresh.length };
  });

  /** Hides a game from the grid. The folder and files are never touched. */  ipcMain.handle("game:hide", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (game) {
      game.hidden = true;
      await persist();
    }
    return { games: store.games };
  });

  ipcMain.handle("game:unhide", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (game) {
      game.hidden = false;
      await persist();
    }
    return { games: store.games };
  });

  ipcMain.handle("locale:status", async () => {
    let leProc = findLocaleEmulator(store.settings.localeEmulatorPath);
    // First run: look for a portable copy so the user is not forced to browse.
    if (!leProc) {
      const { existsSync } = await import("node:fs");
      const drives = ["C:", "D:", "E:", "F:"].filter((d) => existsSync(d + "\\"));
      leProc = await findPortableLocaleEmulator([process.env.USERPROFILE ?? "", ...drives]);
      if (leProc) {
        store.settings.localeEmulatorPath = leProc;
        await persist();
      }
    }
    return { available: Boolean(leProc), path: leProc };
  });

  ipcMain.handle("locale:choose-path", async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Select LEProc.exe",
      properties: ["openFile"],
      filters: [{ name: "LEProc", extensions: ["exe"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    store.settings.localeEmulatorPath = res.filePaths[0];
    await persist();
    return { available: true, path: res.filePaths[0] };
  });

  /**
   * Metadata pass. Confident matches are applied automatically (title + cover);
   * weak ones are returned so the UI can show them for review.
   * Games already matched are skipped, so re-running is cheap.
   */
  ipcMain.handle("metadata:fetch", async () => {
    const results: { id: string; title: string; matched: VndbMatch | null }[] = [];
    const coversDir = path.join(path.dirname(storePath), "covers");
    await fs.mkdir(coversDir, { recursive: true });

    const pending = store.games.filter((g) => !g.vndbId);
    let done = 0;
    win?.webContents.send("metadata:progress", { done: 0, total: pending.length });

    for (const game of pending) {
      const match = await lookupGame(game.folder);
      const confident = match && match.score >= CONFIDENT;
      if (confident) {
        storeVndb(game, match);
        if (match.coverUrl && (await saveCover(coversDir, game.id, match.coverUrl))) {
          // Timestamp busts the renderer's cache for the previous cover URL.
          game.cover = `game-cover://${game.id}?t=${Date.now()}`;
        }
      }
      results.push({ id: game.id, title: game.title, matched: match });
      done++;
      win?.webContents.send("metadata:progress", { done, total: pending.length });
      // Covers resolve lazily over game-cover://, so the grid can fill in live.
      if (confident && game.cover) {
        win?.webContents.send("library:updated", { settings: store.settings, games: store.games });
      }
      // VNDB rate limit is 200 req/min; a small gap keeps us well inside it.
      await new Promise((r) => setTimeout(r, 320));
    }

    await persist();
    return { games: store.games, results };
  });

  ipcMain.handle(
    "metadata:apply",
    async (_e, gameId: string, match: VndbMatch, newTitle?: string) => {
      const game = store.games.find((g) => g.id === gameId);
      if (!game) return { games: store.games, results: [] };
      storeVndb(game, match);
      if (newTitle?.trim()) game.title = newTitle.trim();
      if (match.coverUrl) {
        const coversDir = path.join(path.dirname(storePath), "covers");
        await fs.mkdir(coversDir, { recursive: true });
        await saveCover(coversDir, game.id, match.coverUrl);
        game.cover = `game-cover://${game.id}?t=${Date.now()}`;
      }
      await persist();
      return { games: store.games, results: [] };
    },
  );

  /** Per-game fetch: same matching rules, but scoped to one game. */
  ipcMain.handle("metadata:fetch-one", async (_e, gameId: string) => {
    const game = store.games.find((g) => g.id === gameId);
    if (!game) return { game: null, match: null };
    const match = await lookupGame(game.folder);
    if (match && match.score >= CONFIDENT) {
      const coversDir = path.join(path.dirname(storePath), "covers");
      await fs.mkdir(coversDir, { recursive: true });
      storeVndb(game, match);
      if (match.coverUrl && (await saveCover(coversDir, game.id, match.coverUrl))) {
        game.cover = `game-cover://${game.id}?t=${Date.now()}`;
      }
      await persist();
    }
    return { game, match };
  });

  /**
   * Fills details for games that already matched VNDB but never got their detail
   * block. No searching, so no weak matches and no folder-rename suggestions â€”
   * this only makes developer/tags/score usable for the existing matches.
   */
  ipcMain.handle("metadata:backfill", async () => {
    let stopped = false;
    stopBackfill = () => (stopped = true);

    await backfillDetails(
      store.games,
      lookupById,
      (game, match) => storeVndb(game, match as VndbMatch),
      (done, total) => win?.webContents.send("metadata:progress", { done, total }),
      () => stopped,
    );

    stopBackfill = null;
    await persist();
    return { games: store.games };
  });

  /** Fetches full details for a VNDB id (no search, so no rate-limit concern). */
  ipcMain.handle("metadata:details", async (_e, gameId: string) => {
    const game = store.games.find((g) => g.id === gameId);
    if (!game?.vndbId) return { game: game ?? null };
    const match = await lookupById(game.vndbId);
    if (match) {
      storeVndb(game, match);
      await persist();
    }
    return { game };
  });

  /** Manual search for stubborn games: raw term, several candidates, user picks. */
  ipcMain.handle("metadata:search", async (_e, term: string) => searchVndb(term));

  /**
   * Preview folder renames from official titles. Read-only: nothing moves until
   * the user applies, because a rename breaks the stored exe path.
   */
  ipcMain.handle("rename:preview", () => {
    const plans: RenamePlan[] = [];
    for (const game of store.games) {
      if (!game.vndbId) continue; // only games with a confirmed official title
      // Collision is about sharing a folder, so compare parent folders.
      const siblings = store.games
        .filter((g) => g.parentFolder === game.parentFolder && g.id !== game.id)
        .map((g) => g.folder.toLowerCase());
      const plan = planRename(game.id, game.folder, game.title, new Set(siblings));
      if (plan) plans.push(plan);
    }
    return plans;
  });

  ipcMain.handle("rename:apply", async (_e, gameIds: string[]) => {
    let renamed = 0;
    const failures: { id: string; error: string }[] = [];
    for (const id of gameIds) {
      const game = store.games.find((g) => g.id === id);
      if (!game) continue;
      const dest = sanitizeFolderName(game.title);
      if (!dest || dest === game.folder) continue;

      const currentDir = findGameDir(game);
      if (!currentDir) {
        failures.push({ id, error: "Could not locate the game folder" });
        continue;
      }
      const targetDir = path.join(path.dirname(currentDir), dest);
      if (existsSync(targetDir)) {
        failures.push({ id, error: `"${dest}" already exists` });
        continue;
      }

      try {
        await fs.rename(currentDir, targetDir);
      } catch (err) {
        failures.push({ id, error: (err as Error).message });
        continue;
      }

      // Repoint the exe before the rescan, which keys games by folder path.
      // The id is a hash of that path, so it must move with the folder or the
      // game comes back from the rescan as a stranger with no metadata.
      const relExe = path.relative(currentDir, game.exe);
      game.folder = dest;
      game.rel = `${game.parentFolder}/${dest}`;
      game.id = await stableId(game.rel.toLowerCase());
      game.exe = path.join(targetDir, relExe);
      game.workdir = path.dirname(game.exe);
      await moveCover(coversDirOf(), id, game.id);
      renamed++;
    }

    await persist();
    await rescan();
    return { renamed, failures, games: store.games };
  });

  /**
   * Single-game rename from the detail panel. Differs from the batch preview on
   * one point: the "already reads fine" guard is skipped, because clicking
   * Rename on one game is a deliberate choice for that folder.
   */
  ipcMain.handle("rename:one", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return { ok: false, error: "Game not found" };

    const dest = sanitizeFolderName(game.title);
    if (!dest) return { ok: false, error: "Title is empty after cleaning" };
    if (dest === game.folder) return { ok: false, error: "Folder already matches the title" };

    const currentDir = findGameDir(game);
    if (!currentDir) return { ok: false, error: "Could not locate the game folder" };

    const targetDir = path.join(path.dirname(currentDir), dest);
    if (existsSync(targetDir)) return { ok: false, error: `"${dest}" already exists` };

    try {
      await fs.rename(currentDir, targetDir);
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }

    // Repoint the exe before the rescan, which keys games by folder path.
    // The id hashes that path, so it moves too â€” otherwise the rescan sees a
    // new game and the VNDB data, cover and play stats are lost.
    const relExe = path.relative(currentDir, game.exe);
    game.folder = dest;
    game.rel = `${game.parentFolder}/${dest}`;
    game.id = await stableId(game.rel.toLowerCase());
    game.exe = path.join(targetDir, relExe);
    game.workdir = path.dirname(game.exe);
    await moveCover(coversDirOf(), id, game.id);

    await persist();
    await rescan();
    return { ok: true, renamedTo: dest, games: store.games };
  });

  ipcMain.handle("shell:open-external", async (_e, url: string) => {
    // Only web links: shell.openPath on an exe would be a code-execution hole.
    if (!/^https?:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle("game:open-folder", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (game) await shell.openPath(game.workdir);
  });

  /**
   * Adds a game the scanner cannot find: pick one exe directly, name it, done.
   * Stored under a MANUAL category so a rescan never removes it.
   */
  ipcMain.handle("game:add-manual", async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: "Pick a game executable",
      properties: ["openFile"],
      filters: [{ name: "Launchables", extensions: ["exe", "lnk", "bat", "cmd", "html", "htm"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;

    const exe = res.filePaths[0];
    const workdir = path.dirname(exe);
    const folder = path.basename(workdir);
    // Keyed by the exe path so the same file cannot be added twice.
    const id = await createHash("sha1").update(`manual:${exe.toLowerCase()}`).digest("hex").slice(0, 12);

    if (store.games.some((g) => g.id === id)) return { added: false, games: store.games };

    const game: Game = {
      id,
      title: path.basename(exe, path.extname(exe)),
      exe,
      workdir,
      parentFolder: "Manual",
      category: "Manual",
      categorySource: "custom",
      folder,
      rel: `Manual/${folder}`,
    };
    store.games.push(game);
    await persist();
    return { added: true, games: store.games };
  });

  ipcMain.handle("game:pick-exe", async (_e, id: string) => {    const game = store.games.find((g) => g.id === id);
    const res = await dialog.showOpenDialog(win!, {
      title: "Pick the game exe",
      defaultPath: game?.workdir,
      properties: ["openFile"],
      filters: [{ name: "Launchables", extensions: ["exe", "lnk", "bat", "cmd", "html", "htm"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const chosen = res.filePaths[0];
    if (game) {
      game.exe = chosen;
      game.workdir = path.dirname(chosen);
      game.exeSource = "custom";
      await persist();
    }
    return { exe: chosen };
  });

  ipcMain.handle("game:set-cover", async (_e, id: string) => {
    const game = store.games.find((g) => g.id === id);
    if (!game) return null;
    const res = await dialog.showOpenDialog(win!, {
      title: "Pick cover image",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const coversDir = path.join(path.dirname(storePath), "covers");
    await fs.mkdir(coversDir, { recursive: true });
    const src = res.filePaths[0];
    const dest = path.join(coversDir, `${game.id}${path.extname(src).toLowerCase()}`);
    await fs.copyFile(src, dest);
    game.cover = `game-cover://${game.id}`;
    await persist();
    return { cover: game.cover };
  });

  ipcMain.handle("game:set-favorite", async (_e, id: string, favorite: boolean) => {
    const game = store.games.find((g) => g.id === id);
    if (game) {
      game.favorite = favorite;
      await persist();
    }
    return game?.favorite ?? false;
  });

  ipcMain.handle("game:set-title", async (_e, id: string, title: string) => {
    const game = store.games.find((g) => g.id === id);
    if (game && title.trim()) {
      game.title = title.trim();
      await persist();
    }
    return game?.title ?? null;
  });
}

function registerProtocol() {
  // The built UI is served over a real origin (app://local) instead of file://.
  // ES modules under file:// are blocked by CORS and fail silently with a blank page.
  protocol.handle("app", async (request) => {
    const url = new URL(request.url);
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const distDir = path.join(__dirname, "../dist");
    const filePath = path.normalize(path.join(distDir, rel));
    if (!filePath.startsWith(distDir)) return new Response("Forbidden", { status: 403 });

    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const types: Record<string, string> = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
      };
      return new Response(new Uint8Array(data), {
        headers: { "content-type": types[ext] ?? "application/octet-stream" },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  // game-cover://<id> -> <userData>/covers/<id>.<ext>, full size for the detail panel.
  protocol.handle("game-cover", async (request) => {
    const picked = await pickCover(idFrom(request.url));
    if (!picked) return new Response("", { status: 404 });
    try {
      const data = await fs.readFile(picked.file);
      return new Response(new Uint8Array(data), {
        headers: { "content-type": mimeFor(picked.ext) },
      });
    } catch {
      return new Response("", { status: 404 });
    }
  });

  // game-thumb://<id> -> a grid-sized JPEG, generated once and cached.
  // Covers run up to ~1 MB each; 125 of those is the real startup cost.
  protocol.handle("game-thumb", async (request) => {
    const id = idFrom(request.url);
    const full = await pickCover(id);
    if (!full) return new Response("", { status: 404 });

    const thumbsDir = path.join(path.dirname(storePath), "covers", "thumbs");
    const thumb = path.join(thumbsDir, `${id}.jpg`);
    try {
      // A cover can be replaced; regenerate when the source is newer than the cache.
      const [src, cached] = await Promise.all([fs.stat(full.file), fs.stat(thumb)]);
      if (cached.mtimeMs >= src.mtimeMs) {
        const data = await fs.readFile(thumb);
        return new Response(new Uint8Array(data), { headers: { "content-type": "image/jpeg" } });
      }
    } catch {
      /* no cache yet, build one */
    }

    const source = nativeImage.createFromPath(full.file);
    if (source.isEmpty()) return new Response("", { status: 404 });
    const { width } = source.getSize();
    const scaled =
      width > THUMB_WIDTH
        ? source.resize({ width: THUMB_WIDTH, quality: "good" })
        : source;
    const data = scaled.toJPEG(82);
    try {
      await fs.mkdir(thumbsDir, { recursive: true });
      await fs.writeFile(thumb, data);
    } catch {
      /* a full-size cover still works if the cache cannot be written */
    }
    return new Response(new Uint8Array(data), { headers: { "content-type": "image/jpeg" } });
  });

  protocol.handle("app-bg", async () => {
    const bgDir = path.dirname(storePath);
    for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
      const file = path.join(bgDir, `background${ext}`);
      try {
        const data = await fs.readFile(file);
        return new Response(new Uint8Array(data), { headers: { "content-type": mimeFor(ext) } });
      } catch {
        /* try next ext */
      }
    }
    return new Response("", { status: 404 });
  });
}

/** Grid tiles are ~170px wide; 380 covers them on a 2x display without waste. */
const THUMB_WIDTH = 380;

function idFrom(url: string): string {
  return url.replace(/^game-(cover|thumb):\/\//, "").split("/")[0]?.split("?")[0] ?? "";
}

function mimeFor(ext: string): string {
  return ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
}

/** Newest cover out of the four extensions; covers can be re-fetched in any format. */
async function pickCover(id: string): Promise<{ file: string; ext: string } | null> {
  const coversDir = path.join(path.dirname(storePath), "covers");
  let picked: { file: string; ext: string; mtime: number } | null = null;
  for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
    const file = path.join(coversDir, `${id}${ext}`);
    try {
      const st = await fs.stat(file);
      if (!picked || st.mtimeMs > picked.mtime) picked = { file, ext, mtime: st.mtimeMs };
    } catch {
      /* try next ext */
    }
  }
  return picked ? { file: picked.file, ext: picked.ext } : null;
}

app.whenReady().then(async () => {
  storePath = path.join(app.getPath("userData"), "library.json");
  store = await loadStore(storePath);  registerProtocol();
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
