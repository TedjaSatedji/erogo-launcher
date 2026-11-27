import type { LauncherApi } from "../electron/preload";

/** Grid art is served small; the detail panel keeps the full-resolution cover. */
export function thumbSrc(cover: string | null | undefined): string {
  return cover ? cover.replace(/^game-cover:\/\//, "game-thumb://") : "";
}

/** Human-readable playtime from whole seconds: "0m", "< 1m", "24m", "3h 15m", "42h". */
export function formatPlaytime(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "0m";
  if (seconds < 60) return "< 1m";
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0 || hours >= 100) return `${hours}h`;
  return `${hours}h ${minutes}m`;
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

export interface Game {
  id: string;
  title: string;
  exe: string;
  workdir: string;
  exeSource?: "scan" | "custom";
  category: string;
  /** "folder" when derived from disk, "custom" when assigned by hand. */
  categorySource?: "folder" | "custom";
  parentFolder: string;
  folder: string;
  rel: string;
  cover?: string | null;
  favorite?: boolean;
  /** Kept off the Continue playing shelf while still listed in the grid. */
  hideFromRecent?: boolean;
  /** Hand-kept route checklist; VNDB only suggests names. */
  routes?: { name: string; done: boolean }[];
  lastPlayed?: number | null;
  playCount?: number;
  playtimeSeconds?: number;
  status?: "playing" | "completed" | "on_hold" | "dropped" | null;
  personalRating?: number | null;
  notes?: string;
  savePath?: string | null;
  useLocale?: boolean;
  hidden?: boolean;
  vndbId?: string | null;
  vndb?: VndbDetails | null;
}

export type RootScanMode = "auto" | "flat" | "categorized" | "recursive";

export interface SkippedFolder {
  path: string;
  name: string;
  parentFolder: string;
  reason: string;
}

export interface Settings {
  libraryRoots: string[];
  rootModes?: Record<string, RootScanMode>;
  ignoredFolders?: string[];
  localeEmulatorPath?: string;
  tileSize?: number;
  detailWidth?: number;
  /** Categories created by hand that may have no games yet. */
  extraCategories?: string[];
  /** Saved sidebar order of category names. */
  categoryOrder?: string[];
  /** Grid order: "title" (default), "score", "released", "length", "developer", "recent". */
  sortBy?: string;
  /** Touch mode: sidebar becomes a slide-out drawer with a hamburger toggle. */
  touchMode?: boolean;
  theme?: string;
  backgroundMode?: "none" | "dynamic" | "static";
  backgroundImage?: string | null;
  backgroundBlur?: number;
  backgroundOpacity?: number;
  lastScan?: number;
}

export interface VndbMatch {
  id: string;
  title: string;
  alttitle: string | null;
  coverUrl: string | null;
  released: string | null;
  developer: string | null;
  rating: number | null;
  votecount: number | null;
  lengthMinutes: number | null;
  description: string | null;
  tags: string[];
  score: number;
}

export interface FetchOneResult {
  game: Game | null;
  match: VndbMatch | null;
}

export interface RenamePlan {
  gameId: string;
  currentFolder: string;
  proposedFolder: string;
  reason?: string;
}

export interface MetadataResult {
  id: string;
  title: string;
  matched: VndbMatch | null;
}

export interface State {
  settings: Settings;
  games: Game[];
  offlineRoots?: string[];
  skippedFolders?: SkippedFolder[];
  addedCount?: number;
  addedRoot?: string;
}

declare global {
  interface Window {
    launcher: LauncherApi;
  }
}
