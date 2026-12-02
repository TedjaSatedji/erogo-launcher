import type { LauncherApi } from "../electron/preload";
import type {
  AgeRating,
  DiscordRpcStatus,
  FetchOneResult,
  Game,
  MetadataResult,
  RenamePlan,
  RootScanMode,
  Settings,
  SkippedFolder,
  State,
  UpdateState,
  UpdateStatus,
  VndbDetails,
  VndbMatch,
  VndbRelation,
  VndbScreenshot,
} from "../electron/types";

export type {
  AgeRating,
  DiscordRpcStatus,
  FetchOneResult,
  Game,
  MetadataResult,
  RenamePlan,
  RootScanMode,
  Settings,
  SkippedFolder,
  State,
  UpdateState,
  UpdateStatus,
  VndbDetails,
  VndbMatch,
  VndbRelation,
  VndbScreenshot,
};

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

export const AGE_RATING_LABELS: Record<AgeRating, string> = {
  all: "All Ages",
  "12+": "12+",
  "15+": "15+",
  "17+": "17+",
  "18+": "18+",
};

export function formatAgeRating(rating: AgeRating | null | undefined): string {
  return rating ? AGE_RATING_LABELS[rating] : "";
}

export function effectiveAgeRating(game: Pick<Game, "ageRating" | "vndb">): AgeRating | null {
  return game.ageRating ?? game.vndb?.ageRating ?? null;
}

/** VNDB 0..2 sexual score at or above which covers/screenshots are blurred. */
export const EXPLICIT_SEXUAL_THRESHOLD = 0.8;

export function isCoverBlurred(game: Pick<Game, "ageRating" | "vndb">, blur18Plus?: boolean): boolean {
  if (!blur18Plus) return false;
  const sexual = game.vndb?.imageSexual;
  if (typeof sexual === "number") return sexual >= EXPLICIT_SEXUAL_THRESHOLD;
  return game.ageRating === "18+";
}

declare global {
  interface Window {
    launcher: LauncherApi;
  }
}
