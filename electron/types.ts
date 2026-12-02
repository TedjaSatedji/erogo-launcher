/**
 * Canonical domain types shared across the Electron main process, preload,
 * and React renderer.
 */

export type AgeRating = "all" | "12+" | "15+" | "17+" | "18+";

export type RootScanMode = "auto" | "flat" | "categorized" | "recursive";

export interface SkippedFolder {
  path: string;
  name: string;
  parentFolder: string;
  reason: string;
}

export interface VndbRelation {
  id: string;
  title: string;
  relation: string;
}

export interface VndbScreenshot {
  url: string;
  thumbnail: string;
  sexual: number;
  violence: number;
}

export interface VndbDetails {
  title: string;
  alttitle: string | null;
  coverUrl?: string | null;
  released: string | null;
  developer: string | null;
  rating: number | null;
  votecount: number | null;
  lengthMinutes: number | null;
  description: string | null;
  tags: string[];
  ageRating?: AgeRating | null;
  imageSexual?: number | null;
  relations?: VndbRelation[];
  screenshots?: VndbScreenshot[];
}

export interface VndbMatch {
  id: string;
  title: string;
  alttitle: string | null;
  coverUrl: string | null;
  released: string | null;
  developer: string | null;
  /** 1-10 community average, or null when unrated. */
  rating: number | null;
  votecount: number | null;
  /** Play length in minutes, when enough voters reported it. */
  lengthMinutes: number | null;
  description: string | null;
  tags: string[];
  ageRating: AgeRating | null;
  imageSexual: number | null;
  relations: VndbRelation[];
  screenshots: VndbScreenshot[];
  score: number;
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
  /** Daily playtime buckets keyed by local calendar date ("YYYY-MM-DD") in whole seconds. */
  dailyPlaytime?: Record<string, number>;
  /** Completion status set by the user. */
  status?: "playing" | "completed" | "on_hold" | "dropped" | null;
  /** Personal 1-10 score. */
  personalRating?: number | null;
  /** Manual age-rating override; null/undefined falls back to VNDB's rating. */
  ageRating?: AgeRating | null;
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

export interface EntryCache {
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

export interface RootCache {
  mtimeMs: number;
  /** Keyed by first-level folder name (a category, or a flat game). */
  entries: Record<string, EntryCache>;
}

/**
 * What a previous scan saw, so the next one can skip folders whose mtime has
 * not moved. Advisory only: anything doubtful falls back to a full walk.
 */
export interface ScanCache {
  /** Keyed by root path. */
  roots: Record<string, RootCache>;
}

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
  /** Blur 18+ game covers across grids and detail views. */
  blur18Plus?: boolean;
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
  scanCache?: ScanCache | null;
  lastScan?: number;
  /** Enable Discord Rich Presence while playing a game. */
  discordRpcEnabled?: boolean;
  /** User-supplied Discord Application Client ID (17-20 digit snowflake). */
  discordRpcClientId?: string;
  /** Mask 18+ / explicit game titles as "Playing a Visual Novel" on Discord. */
  discordRpcHide18Plus?: boolean;
  /** Auto-detect games launched outside Erogo to track playtime & Discord RPC. */
  autoDetectRunningGames?: boolean;
  /** Automatically check for launcher updates on startup. */
  autoCheckUpdates?: boolean;
}

export type UpdateState =
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "error"
  | "unsupported";

export interface UpdateStatus {
  state: UpdateState;
  currentVersion: string;
  latestVersion?: string | null;
  progress?: number | null;
  releaseUrl?: string | null;
  portable?: boolean;
  error?: string | null;
}

export interface DiscordRpcStatus {
  state: "disabled" | "no-client-id" | "disconnected" | "connected";
  gameTitle?: string | null;
}

export interface Store {
  settings: Settings;
  games: Game[];
  /** Metadata/playtime for games from removed roots, so re-adding restores them. */
  archivedGames?: Game[];
  offlineRoots?: string[];
  skippedFolders?: SkippedFolder[];
}

export interface RenamePlan {
  gameId: string;
  currentFolder: string;
  proposedFolder: string;
  /** Refused renames still appear in the plan so the UI can explain why. */
  reason?: string;
}

export interface FetchOneResult {
  game: Game | null;
  match: VndbMatch | null;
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
