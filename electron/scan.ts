import { promises as fs } from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";
import { chooseExe, isJunkDir, isLaunchableFile, titleFromFolder, type ExeCandidate } from "./pick";

export type RootScanMode = "auto" | "flat" | "categorized" | "recursive";

export interface SkippedFolder {
  path: string;
  name: string;
  parentFolder: string;
  reason: string;
}

export interface ScanOptions {
  rootModes?: Record<string, RootScanMode>;
  ignoredFolders?: string[];
  force?: boolean;
}

export interface ScanResult {
  games: Game[];
  cache: ScanCache;
  offlineRoots: string[];
  skipped: SkippedFolder[];
}

export interface Game {
  id: string;
  title: string;
  /** Absolute path to the exe to launch. */
  exe: string;
  workdir: string;
  /** "scan" when auto-picked, "custom" when chosen manually via Change exe. */
  exeSource?: "scan" | "custom";
  /** Folder directly above the game on disk, e.g. "HQ Eroge". Read-only truth. */
  parentFolder: string;
  /** Label to browse by. Defaults to parentFolder, editable by the user. */
  category: string;
  /** Whether `category` came from the folder layout or was set by hand. */
  categorySource: "folder" | "custom";
  folder: string;
  /** Relative path inside the library, for display and stable ids. */
  rel: string;
  cover?: string | null;
  favorite?: boolean;
  lastPlayed?: number | null;
  playCount?: number;
  /** Accumulated playtime in whole seconds across tracked sessions. */
  playtimeSeconds?: number;
  /** Completion status set by the user. */
  status?: "playing" | "completed" | "on_hold" | "dropped" | null;
  /** Personal 1-10 score. */
  personalRating?: number | null;
  /** Free-form user notes. */
  notes?: string;
  /** Linked save-data folder on disk. */
  savePath?: string | null;
  /** Launch through Locale Emulator (needed by many Japanese-only engines). */
  useLocale?: boolean;
  /** Hidden from the grid. Never touches the folder on disk. */
  hidden?: boolean;
  /** Keeps a played game off the Continue playing shelf, without hiding it from the grid. */
  hideFromRecent?: boolean;
  /** A hand-kept checklist of routes. Free text; VNDB only ever suggests. */
  routes?: { name: string; done: boolean }[];
  /** VNDB id (v123) once metadata was applied, for re-fetching later. */
  vndbId?: string | null;
  /** Cached VNDB details, so the panel needs no network round-trip. */
  vndb?: VndbDetails | null;
}

export interface VndbDetails {
  title: string;
  alttitle: string | null;
  released: string | null;
  developer: string | null;
  rating: number | null;
  votecount: number | null;
  lengthMinutes: number | null;
  description: string | null;
  tags: string[];
}

const MAX_EXE_DEPTH = 3; // games live at root; a few are one or two levels down

/**
 * What a previous scan saw, so the next one can skip folders whose mtime has
 * not moved. Advisory only: anything doubtful falls back to a full walk.
 */
export interface ScanCache {
  /** Keyed by root path. */
  roots: Record<string, RootCache>;
}

interface RootCache {
  mtimeMs: number;
  /** Keyed by first-level folder name (a category, or a flat game). */
  entries: Record<string, EntryCache>;
}

interface EntryCache {
  /** Games found in this folder, so an unchanged folder can be replayed whole. */
  games: Game[];
  /** Skipped folders found in this entry, so cached replays preserve them. */
  skipped?: SkippedFolder[];
  /** Folder mtime when it was walked; a newer mtime means it changed. */
  mtimeMs: number;
  /** When the walk happened; the settle window is measured from here. */
  scannedAt: number;
  /** Scan mode active when this entry was cached. */
  mode?: RootScanMode;
  /** Direct child folder mtimes so NTFS nested additions/removals invalidate cache. */
  childMtimes?: Record<string, number>;
}

const MAX_RECURSIVE_DEPTH = 4;

/** Engine markers that identify a folder as a single game even if its exe is nested. */
const GAME_MARKER_FILES = new Set([
  "unityplayer.dll",
  "game.rgss3a",
  "game.rgss2a",
  "game.rgssad",
  "nw.dll",
  "nw_elf.dll",
]);
const GAME_MARKER_DIRS = new Set(["renpy", "www"]);

async function hasGameMarker(dir: string): Promise<boolean> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const low = e.name.toLowerCase();
      if (e.isFile() && GAME_MARKER_FILES.has(low)) return true;
      if (e.isDirectory() && GAME_MARKER_DIRS.has(low)) return true;
    }
  } catch {
    /* unreadable */
  }
  return false;
}

async function collectChildMtimes(dir: string, children: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const c of children) {
    const m = await mtimeOf(path.join(dir, c));
    if (m !== null) out[c] = m;
  }
  return out;
}

async function isEntryFresh(
  prior: EntryCache | undefined,
  parentPath: string,
  parentMtime: number,
  mode: RootScanMode,
  force: boolean,
): Promise<boolean> {
  if (force || !prior) return false;
  if ((prior.mode ?? "auto") !== mode) return false;
  if (parentMtime >= prior.scannedAt) return false;
  if (prior.childMtimes) {
    const currentDirs = await readDirs(parentPath);
    const cachedKeys = Object.keys(prior.childMtimes);
    if (currentDirs.length !== cachedKeys.length) return false;
    for (const c of currentDirs) {
      if (prior.childMtimes[c] === undefined) return false;
      const cm = await mtimeOf(path.join(parentPath, c));
      if (cm === null || cm >= prior.scannedAt) return false;
    }
  }
  return true;
}

/**
 * Incremental scanLibrary. Only folders whose mtime (or direct child folder mtime)
 * moved are walked, turning a rescan into stats instead of hundreds of deep walks.
 * Returns games, updated cache, any offline roots, and skipped folders.
 */
export async function scanLibraryCached(
  roots: string[],
  previous: ScanCache | null,
  options?: ScanOptions,
): Promise<ScanResult> {
  const cache: ScanCache = { roots: {} };
  const games: Game[] = [];
  const offlineRoots: string[] = [];
  const skipped: SkippedFolder[] = [];
  const byId = new Set<string>();
  const scanStart = Date.now();
  const force = Boolean(options?.force);
  const ignoredSet = new Set((options?.ignoredFolders ?? []).map((p) => p.toLowerCase()));

  const add = async (
    exe: string,
    parentFolder: string,
    rel: string,
    folder: string,
    titleSource: string,
  ): Promise<Game> => {
    const id = await stableId(rel.toLowerCase());
    const game: Game = {
      id,
      title: titleFromFolder(titleSource),
      exe,
      workdir: path.dirname(exe),
      parentFolder,
      category: parentFolder,
      categorySource: "folder",
      folder,
      rel,
    };
    return game;
  };

  const keep = (g: Game) => {
    if (byId.has(g.id)) return; // same folder reachable from two roots
    byId.add(g.id);
    games.push(g);
  };

  const walkRecursiveEntry = async (
    dir: string,
    depth: number,
    rootName: string,
    relSegments: string[],
    found: Game[],
    entrySkipped: SkippedFolder[],
  ): Promise<void> => {
    if (ignoredSet.has(dir.toLowerCase())) return;
    if (isJunkDir([path.basename(dir)])) return;

    const direct = await exesHere(dir);
    const directBest = chooseExe(direct, path.basename(dir));
    const marker = !directBest && (await hasGameMarker(dir));

    if (directBest || marker) {
      const candidates = directBest ? direct : await exesUnder(dir, MAX_EXE_DEPTH);
      const folderName = path.basename(dir);
      const best = chooseExe(candidates, folderName);
      if (best) {
        const parentFolder = relSegments.length <= 1 ? rootName : relSegments[relSegments.length - 2]!;
        const rel = relSegments.length === 1 ? `${folderName}/${folderName}` : relSegments.join("/");
        const g = await add(best.abs, parentFolder, rel, folderName, folderName);
        keep(g);
        found.push(g);
        return;
      }
    }

    const subdirs = await readDirs(dir);
    if (subdirs.length === 0 || depth >= MAX_RECURSIVE_DEPTH) {
      // Leaf folder with no direct exe — try deep search before marking skipped.
      const deep = await exesUnder(dir, MAX_EXE_DEPTH);
      const folderName = path.basename(dir);
      const best = chooseExe(deep, folderName);
      if (best) {
        const parentFolder = relSegments.length <= 1 ? rootName : relSegments[relSegments.length - 2]!;
        const rel = relSegments.length === 1 ? `${folderName}/${folderName}` : relSegments.join("/");
        const g = await add(best.abs, parentFolder, rel, folderName, folderName);
        keep(g);
        found.push(g);
      } else {
        const parentFolder = relSegments.length <= 1 ? rootName : relSegments[relSegments.length - 2]!;
        entrySkipped.push({
          path: dir,
          name: folderName,
          parentFolder,
          reason: "No launchable executable found",
        });
      }
      return;
    }

    for (const sub of subdirs) {
      await walkRecursiveEntry(
        path.join(dir, sub),
        depth + 1,
        rootName,
        [...relSegments, sub],
        found,
        entrySkipped,
      );
    }
  };

  for (const root of roots) {
    const mode: RootScanMode = options?.rootModes?.[root] ?? "auto";
    const rootMtime = await mtimeOf(root);
    if (rootMtime === null) {
      offlineRoots.push(root);
      const prevRoot = previous?.roots[root];
      if (prevRoot) {
        for (const entry of Object.values(prevRoot.entries)) {
          for (const g of entry.games) keep({ ...g });
        }
        cache.roots[root] = prevRoot;
      }
      continue;
    }

    const rootName = path.basename(root);
    const priorRoot = previous?.roots[root];
    const priorEntries = priorRoot?.entries ?? {};
    const entries: Record<string, EntryCache> = {};

    for (const parent of await readDirs(root)) {
      const parentPath = path.join(root, parent);
      if (ignoredSet.has(parentPath.toLowerCase())) continue;

      const parentMtime = await mtimeOf(parentPath);
      if (parentMtime === null) continue; // vanished mid-walk

      const prior = priorEntries[parent];
      if (await isEntryFresh(prior, parentPath, parentMtime, mode, force)) {
        for (const g of prior!.games) keep({ ...g });
        if (prior!.skipped) skipped.push(...prior!.skipped);
        entries[parent] = prior!;
        continue;
      }

      if (mode === "recursive") {
        const found: Game[] = [];
        const entrySkipped: SkippedFolder[] = [];
        await walkRecursiveEntry(parentPath, 1, rootName, [parent], found, entrySkipped);
        skipped.push(...entrySkipped);
        const subdirs = await readDirs(parentPath);
        entries[parent] = {
          games: found,
          skipped: entrySkipped,
          mtimeMs: parentMtime,
          scannedAt: scanStart,
          mode,
          childMtimes: await collectChildMtimes(parentPath, subdirs),
        };
        continue;
      }

      if (mode === "flat") {
        const best = chooseExe(await exesUnder(parentPath, MAX_EXE_DEPTH), parent);
        if (best) {
          const flat = await add(best.abs, rootName, `${parent}/${parent}`, parent, parent);
          keep(flat);
          entries[parent] = { games: [flat], mtimeMs: parentMtime, scannedAt: scanStart, mode };
        } else {
          const s: SkippedFolder = {
            path: parentPath,
            name: parent,
            parentFolder: rootName,
            reason: "No launchable executable found",
          };
          skipped.push(s);
          entries[parent] = { games: [], skipped: [s], mtimeMs: parentMtime, scannedAt: scanStart, mode };
        }
        continue;
      }

      // "auto" or "categorized": in auto, a depth-0 exe or engine marker marks a flat game.
      if (mode === "auto") {
        const directBest = chooseExe(await exesHere(parentPath), parent);
        const marker = !directBest && (await hasGameMarker(parentPath));
        const flatBest = directBest ?? (marker ? chooseExe(await exesUnder(parentPath, MAX_EXE_DEPTH), parent) : null);
        if (flatBest) {
          const flat = await add(flatBest.abs, rootName, `${parent}/${parent}`, parent, parent);
          keep(flat);
          entries[parent] = { games: [flat], mtimeMs: parentMtime, scannedAt: scanStart, mode };
          continue;
        }
      }

      // Categorised root: children are games.
      const found: Game[] = [];
      const entrySkipped: SkippedFolder[] = [];
      const childDirs = await readDirs(parentPath);
      for (const entry of childDirs) {
        const gameDir = path.join(parentPath, entry);
        if (ignoredSet.has(gameDir.toLowerCase())) continue;
        const best = chooseExe(await exesUnder(gameDir, MAX_EXE_DEPTH), entry);
        if (!best) {
          entrySkipped.push({
            path: gameDir,
            name: entry,
            parentFolder: parent,
            reason: "No launchable executable found",
          });
          continue;
        }
        const g = await add(best.abs, parent, `${parent}/${entry}`, entry, entry);
        keep(g);
        found.push(g);
      }
      skipped.push(...entrySkipped);
      entries[parent] = {
        games: found,
        skipped: entrySkipped,
        mtimeMs: parentMtime,
        scannedAt: scanStart,
        mode,
        childMtimes: await collectChildMtimes(parentPath, childDirs),
      };
    }

    cache.roots[root] = { mtimeMs: rootMtime, entries };
  }

  // If every single root is unavailable, abort so callers never mistake an
  // unplugged library for an empty one.
  if (roots.length > 0 && offlineRoots.length === roots.length) {
    throw new Error(`Library folder is unavailable: ${offlineRoots[0]}`);
  }

  // A folder-level default only; mergeStore keeps per-game values on top.
  return {
    games: games.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" })),
    cache,
    offlineRoots,
    skipped,
  };
}

/** mtime in ms, or null when the path cannot be read. */
async function mtimeOf(p: string): Promise<number | null> {
  try {
    return (await fs.stat(p)).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Walks <root>/<parent>/<game> for every root and returns pickable games.
 * Games sitting directly under a root (a "flat" root) are also picked up and
 * filed under the root's own name, so they do not become one-game categories.
 * Deliberately not recursive beyond MAX_EXE_DEPTH: deep node_modules-style trees are noise.
 * "Container" folders that hold no exe but hold sub-folders are descended into.
 */
export async function scanLibrary(roots: string[]): Promise<Game[]> {
  const games: Game[] = [];
  const byId = new Map<string, Game>();

  const add = async (exe: string, parentFolder: string, rel: string, folder: string, titleSource: string) => {
    // Id is the folder path, so covers/favorites survive adding or moving roots.
    const id = await stableId(rel.toLowerCase());
    if (byId.has(id)) return; // same folder reachable from two roots
    const game: Game = {
      id,
      title: titleFromFolder(titleSource),
      exe,
      workdir: path.dirname(exe),
      parentFolder,
      category: parentFolder,
      categorySource: "folder",
      folder,
      rel,
    };
    byId.set(id, game);
    games.push(game);
  };

  for (const root of roots) {
    const rootName = path.basename(root);
    const firstLevel = await readDirs(root);

    for (const parent of firstLevel) {
      const parentPath = path.join(root, parent);

      // Flat root: only an exe sitting *directly* in this folder makes it a game.
      // Deeper exes belong to child game folders, so they must not trigger this.
      const directBest = chooseExe(await exesHere(parentPath), parent);
      if (directBest) {
        await add(directBest.abs, rootName, `${parent}/${parent}`, parent, parent);
        // A flat game's subfolders are patches/tools, not other games.
        continue;
      }

      // Categorised root: children of the parent are games.
      for (const entry of await readDirs(parentPath)) {
        const gameDir = path.join(parentPath, entry);
        const found = await exesUnder(gameDir, MAX_EXE_DEPTH);
        const best = chooseExe(found, entry);
        if (!best) continue;
        await add(best.abs, parent, `${parent}/${entry}`, entry, entry);
      }
    }
  }

  return games.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }));
}

interface Candidate {
  abs: string;
  rel: string;
}

async function exesUnder(gameDir: string, maxDepth: number): Promise<(ExeCandidate & { rel: string })[]> {
  const out: (ExeCandidate & { rel: string })[] = [];
  await walk(gameDir, 0, maxDepth, [], out);
  return out;
}

/** Exes directly inside one folder, no recursion. Used for flat-root detection. */
async function exesHere(dir: string): Promise<(ExeCandidate & { rel: string })[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: (ExeCandidate & { rel: string })[] = [];
  for (const e of entries) {
    if (!e.isFile() || !isLaunchableFile(e.name)) continue;
    const abs = path.join(dir, e.name);
    let size = 0;
    try {
      size = (await fs.stat(abs)).size;
    } catch {
      /* size 0 only weakens the prior */
    }
    out.push({ abs, name: e.name, size, rel: e.name });
  }
  return out;
}

async function walk(
  dir: string,
  depth: number,
  maxDepth: number,
  segments: string[],
  out: (ExeCandidate & { rel: string })[],
): Promise<void> {
  if (depth > maxDepth) return;
  if (isJunkDir(segments)) return;

  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const e of entries) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      await walk(abs, depth + 1, maxDepth, [...segments, e.name], out);
    } else if (e.isFile() && isLaunchableFile(e.name)) {
      let size = 0;
      try {
        size = (await fs.stat(abs)).size;
      } catch {
        /* size 0 just weakens the prior */
      }
      out.push({ abs, name: e.name, size, rel: [...segments, e.name].join("/") });
    }
  }
}

async function readDirs(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** Id for a library-relative path. Renames must recompute it to stay the same game. */
export async function stableId(rel: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha1").update(rel).digest("hex").slice(0, 12);
}
