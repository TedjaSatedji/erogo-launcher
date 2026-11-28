import type { QuickFilter } from "../components/Filters";
import { effectiveAgeRating, type Game, type Settings } from "../types";

export const UNCATEGORIZED = "All";

/** Builds the ordered sidebar category list (always starting with "All"). */
export function computeCategories(games: Game[], settings: Settings): string[] {
  const set = new Set(games.filter((g) => !g.hidden).map((g) => g.category));
  for (const c of settings.extraCategories ?? []) set.add(c);
  const all = Array.from(set);
  const order = settings.categoryOrder ?? [];
  const rank = (c: string) => {
    const i = order.indexOf(c);
    return i === -1 ? order.length : i;
  };
  return [
    UNCATEGORIZED,
    ...all.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)),
  ];
}

export interface FilterOptions {
  category: string;
  quickFilter: QuickFilter;
  query: string;
}

/** Filters visible games by category, quick filter, age rating, and search query. */
export function filterGames(games: Game[], { category, quickFilter, query }: FilterOptions): Game[] {
  const q = query.trim().toLowerCase();
  const matchesQuery = (g: Game) =>
    !q ||
    g.title.toLowerCase().includes(q) ||
    g.folder.toLowerCase().includes(q) ||
    (g.vndb?.developer ?? "").toLowerCase().includes(q) ||
    (g.vndb?.tags ?? []).some((t) => t.toLowerCase().includes(q));

  return games.filter((g) => {
    if (g.hidden) return false;
    if (category !== UNCATEGORIZED && g.category !== category) return false;
    if (quickFilter === "favorites" && !g.favorite) return false;
    if (quickFilter === "unplayed" && ((g.playCount ?? 0) > 0 || (g.playtimeSeconds ?? 0) > 0)) {
      return false;
    }
    if (
      (quickFilter === "playing" ||
        quickFilter === "completed" ||
        quickFilter === "on_hold" ||
        quickFilter === "dropped") &&
      g.status !== quickFilter
    ) {
      return false;
    }
    if (quickFilter === "age:unrated" && effectiveAgeRating(g) !== null) return false;
    if (quickFilter.startsWith("age:") && quickFilter !== "age:unrated") {
      if (effectiveAgeRating(g) !== quickFilter.slice(4)) return false;
    }
    return matchesQuery(g);
  });
}

/** Sorts a filtered game list by the selected sort key, breaking ties by title. */
export function sortGames(games: Game[], sortBy: string): Game[] {
  const byTitle = (a: Game, b: Game) =>
    a.title.localeCompare(b.title, "en", { sensitivity: "base" });
  const desc = (pick: (g: Game) => number | null | undefined) => (a: Game, b: Game) =>
    (pick(b) ?? -1) - (pick(a) ?? -1) || byTitle(a, b);
  const text = (pick: (g: Game) => string | null | undefined) => (a: Game, b: Game) =>
    (pick(a) ?? "\uffff").localeCompare(pick(b) ?? "\uffff") || byTitle(a, b);

  const sorters: Record<string, (a: Game, b: Game) => number> = {
    title: byTitle,
    score: desc((g) => g.vndb?.rating),
    released: text((g) => g.vndb?.released),
    length: desc((g) => g.vndb?.lengthMinutes),
    developer: text((g) => g.vndb?.developer),
    recent: desc((g) => g.lastPlayed),
    playtime: desc((g) => g.playtimeSeconds),
  };
  return [...games].sort(sorters[sortBy] ?? byTitle);
}
