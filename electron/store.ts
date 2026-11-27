import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { Game, RootScanMode, SkippedFolder } from "./scan";

export interface Settings {
  /** One or more parent folders; each holds category folders or games. */
  libraryRoots: string[];
  /** Per-root scan mode; defaults to "auto" when omitted. */
  rootModes?: Record<string, RootScanMode>;
  /** Folder paths dismissed from the skipped-folders list. */
  ignoredFolders?: string[];
  /** Override path to LEProc.exe; empty means auto-detect. */
  localeEmulatorPath?: string;
  /** Min tile width in px for the game grid; persisted across restarts. */
  tileSize?: number;
  /** Docked right detail sidebar width in px (300-560). */
  detailWidth?: number;
  /** Categories you created that may have no games yet. */
  extraCategories?: string[];
  /** Saved sidebar order of category names. */
  categoryOrder?: string[];
  /** Grid order: "title" (default), "score", "released", "length", "developer", "recent". */
  sortBy?: string;
  /** Touch mode: sidebar becomes a slide-out drawer with a hamburger toggle. */
  touchMode?: boolean;
  /** UI color theme id (e.g. "rose", "sakura", "ocean", "light"). */
  theme?: string;
  /** Background layer mode: "none", "dynamic" (from game covers), or "static". */
  backgroundMode?: "none" | "dynamic" | "static";
  /** Protocol URL for a user-chosen static background image. */
  backgroundImage?: string | null;
  /** Blur radius in px (0-40) for the background image. */
  backgroundBlur?: number;
  /** Opacity percentage (10-85) for the background image. */
  backgroundOpacity?: number;
  /** Per-folder mtime cache so a rescan only walks what changed. */
  scanCache?: import("./scan").ScanCache | null;
  lastScan?: number;
}

export interface Store {
  settings: Settings;
  games: Game[];
  /** Metadata/playtime for games from removed roots, so re-adding restores them. */
  archivedGames?: Game[];
  offlineRoots?: string[];
  skippedFolders?: SkippedFolder[];
}

/** Metadata worth persisting across rescans; keyed by game id (hash of rel path). */
const PRESERVED = [
  "exe",
  "workdir",
  "exeSource",
  "cover",
  "favorite",
  "lastPlayed",
  "playCount",
  "playtimeSeconds",
  "status",
  "personalRating",
  "notes",
  "savePath",
  "title",
  "useLocale",
  "hidden",
  "hideFromRecent",
  "routes",
  "category",
  "categorySource",
  "vndbId",
  "vndb",
] as const;

export async function loadStore(file: string): Promise<Store> {
  try {
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as Partial<Store> & { settings?: { libraryRoot?: string } };
    // Migrate the single-root format written by earlier builds.
    const legacy = parsed.settings?.libraryRoot;
    const roots = parsed.settings?.libraryRoots ?? (legacy ? [legacy] : []);
    return {
      settings: {
        lastScan: parsed.settings?.lastScan,
        libraryRoots: roots,
        rootModes: parsed.settings?.rootModes ?? {},
        ignoredFolders: parsed.settings?.ignoredFolders ?? [],
        localeEmulatorPath: parsed.settings?.localeEmulatorPath,
        tileSize: parsed.settings?.tileSize,
        detailWidth: parsed.settings?.detailWidth,
        extraCategories: parsed.settings?.extraCategories ?? [],
        categoryOrder: parsed.settings?.categoryOrder ?? [],
        sortBy: parsed.settings?.sortBy ?? "title",
        touchMode: parsed.settings?.touchMode ?? false,
        theme: parsed.settings?.theme ?? "rose",
        backgroundMode: parsed.settings?.backgroundMode ?? "none",
        backgroundImage: parsed.settings?.backgroundImage ?? null,
        backgroundBlur: parsed.settings?.backgroundBlur ?? 5,
        backgroundOpacity: parsed.settings?.backgroundOpacity ?? 42,
        scanCache: parsed.settings?.scanCache ?? null,
      },
      // Older builds had no parentFolder/categorySource; fill them from category.
      games: (Array.isArray(parsed.games) ? parsed.games : []).map((g) => ({
        ...g,
        parentFolder: g.parentFolder ?? g.category ?? "Uncategorised",
        categorySource: g.categorySource ?? "folder",
      })),
      archivedGames: Array.isArray(parsed.archivedGames) ? parsed.archivedGames : [],
    };
  } catch {
    return { settings: { libraryRoots: [] }, games: [] };
  }
}

const writeQueue = new Map<string, Promise<void>>();

export function saveStore(file: string, store: Store): Promise<void> {
  const prev = writeQueue.get(file) ?? Promise.resolve();
  const next = prev
    .catch(() => {
      /* keep the queue moving if an earlier write failed */
    })
    .then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      // write-then-rename so a crash mid-write cannot corrupt the library
      const tmp = `${file}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
      await fs.rename(tmp, file);
    });
  writeQueue.set(file, next);
  return next;
}

export interface RelinkPair {
  fromId: string;
  toId: string;
}

function applyPreserved(g: Game, old: Game, relinked = false): Game {
  const merged: Game = { ...g };
  const keepCustomExe = old.exeSource === "custom" && (!relinked || existsSync(old.exe));
  for (const key of PRESERVED) {
    // A folder-derived category must follow the folder, not the old value.
    if (key === "category" && old.categorySource !== "custom") continue;
    // Only a hand-picked executable overrides what the scanner found, and not if it's a dead path after a move.
    if ((key === "exe" || key === "workdir" || key === "exeSource") && !keepCustomExe) continue;
    const value = old[key];
    if (value !== undefined && value !== null && value !== "") {
      Object.assign(merged, { [key]: value });
    }
  }
  return merged;
}

/**
 * Re-applies user metadata from the previous store onto freshly scanned games.
 * If a game's id changed (e.g. moved to another category or switched root mode),
 * falls back to a unique match by folder + exe basename so covers/playtime survive.
 */
export function mergeStoreWithRelinks(
  games: Game[],
  previous: Game[],
): { games: Game[]; relinks: RelinkPair[] } {
  const byId = new Map(previous.map((g) => [g.id, g]));
  const matchedPrevIds = new Set<string>();
  for (const g of games) {
    if (byId.has(g.id)) matchedPrevIds.add(g.id);
  }

  // Index unmatched non-manual previous games by (folder, exe basename) for safe relinking.
  const unmatchedByKey = new Map<string, Game[]>();
  for (const old of previous) {
    if (matchedPrevIds.has(old.id) || old.rel.startsWith("Manual/")) continue;
    const key = `${old.folder.toLowerCase()}\0${path.basename(old.exe).toLowerCase()}`;
    const list = unmatchedByKey.get(key) ?? [];
    list.push(old);
    unmatchedByKey.set(key, list);
  }

  const relinks: RelinkPair[] = [];

  const mergedGames = games.map((g) => {
    let old = byId.get(g.id);
    let relinked = false;
    if (!old) {
      const key = `${g.folder.toLowerCase()}\0${path.basename(g.exe).toLowerCase()}`;
      const candidates = unmatchedByKey.get(key);
      if (candidates && candidates.length === 1) {
        old = candidates[0]!;
        unmatchedByKey.delete(key);
        relinks.push({ fromId: old.id, toId: g.id });
        relinked = true;
      }
    }
    return old ? applyPreserved(g, old, relinked) : g;
  });

  return { games: mergedGames, relinks };
}

/** Returns true if a game has any user-edited metadata or playtime worth archiving. */
export function hasUserMetadata(g: Game): boolean {
  return Boolean(
    (g.playtimeSeconds && g.playtimeSeconds > 0) ||
      (g.playCount && g.playCount > 0) ||
      g.lastPlayed ||
      g.favorite ||
      g.status ||
      g.personalRating != null ||
      (g.notes && g.notes.trim()) ||
      g.savePath ||
      g.vndbId ||
      g.vndb ||
      (g.routes && g.routes.length > 0) ||
      g.useLocale ||
      g.hidden ||
      g.hideFromRecent ||
      g.categorySource === "custom" ||
      g.exeSource === "custom" ||
      g.cover,
  );
}

/** Re-applies user metadata from the previous store onto freshly scanned games by id. */
export function mergeStore(games: Game[], previous: Game[]): Game[] {
  const byId = new Map(previous.map((g) => [g.id, g]));
  return games.map((g) => {
    const old = byId.get(g.id);
    return old ? applyPreserved(g, old) : g;
  });
}
