import { existsSync } from "node:fs";
import path from "node:path";
import type { BrowserWindow } from "electron";
import type { PlaytimeTracker } from "./playtime";
import type { DiscordRpcStatus, Game, State, Store, UpdateStatus, VndbDetails, VndbMatch } from "./types";

export interface AppContext {
  getStore: () => Store;
  setStore: (next: Store) => void;
  persist: () => Promise<void>;
  getWin: () => BrowserWindow | null;
  getStorePath: () => string;
  getCoversDir: () => string;
  statePayload: () => State;
  rescan: (force?: boolean) => Promise<{ games: Game[]; added: Game[] }>;
  playtime: PlaytimeTracker;
  syncDiscordRpc: () => void;
  getDiscordStatus: () => DiscordRpcStatus;
  syncAutoDetect: () => void;
  getUpdateStatus: () => UpdateStatus;
  checkForUpdates: (manual?: boolean) => Promise<UpdateStatus>;
  downloadUpdate: () => Promise<UpdateStatus>;
  installUpdate: () => Promise<void>;
}

/** Copies a VNDB match onto the game record for the detail panel. */
export function storeVndb(game: Game, match: VndbMatch): void {
  game.vndbId = match.id;
  const details: VndbDetails = {
    title: match.title,
    alttitle: match.alttitle,
    coverUrl: match.coverUrl ?? null,
    released: match.released,
    developer: match.developer,
    rating: match.rating,
    votecount: match.votecount,
    lengthMinutes: match.lengthMinutes,
    description: match.description,
    tags: match.tags,
    ageRating: match.ageRating ?? null,
    imageSexual: match.imageSexual ?? null,
    relations: match.relations ?? [],
    screenshots: match.screenshots ?? [],
  };
  game.vndb = details;
}

/**
 * The game's top-level folder, derived from the exe path so it stays correct
 * even if a library root was moved. The exe sits inside the game folder.
 */
export function findGameDir(game: Game): string | null {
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
