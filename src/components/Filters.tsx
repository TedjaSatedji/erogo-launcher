import { useMemo } from "react";
import type { Game } from "../types";

export type QuickFilter =
  | "all"
  | "favorites"
  | "unplayed"
  | "playing"
  | "completed"
  | "on_hold"
  | "dropped"
  | "age:all"
  | "age:12+"
  | "age:15+"
  | "age:17+"
  | "age:18+"
  | "age:unrated";

interface Props {
  games: Game[];
  sortBy: string;
  onSort: (next: string) => void;
  quickFilter: QuickFilter;
  onQuickFilter: (next: QuickFilter) => void;
  onRandom: () => void;
  canRandom: boolean;
}

const QUICK_FILTERS: [QuickFilter, string][] = [
  ["all", "All"],
  ["favorites", "★ Favorites"],
  ["unplayed", "Unplayed"],
  ["playing", "Playing"],
  ["completed", "Completed"],
  ["on_hold", "On Hold"],
  ["dropped", "Dropped"],
];

const AGE_FILTERS: [QuickFilter, string][] = [
  ["age:all", "All Ages"],
  ["age:12+", "12+"],
  ["age:15+", "15+"],
  ["age:17+", "17+"],
  ["age:18+", "18+"],
  ["age:unrated", "Unrated"],
];

const SORTS = [
  ["title", "Title"],
  ["score", "Score"],
  ["released", "Released"],
  ["length", "Length"],
  ["developer", "Developer"],
  ["recent", "Last played"],
  ["playtime", "Playtime"],
] as const;

/**
 * Only a sort picker. Developer and tag searching already happens through the
 * search box, so a second set of pickers would duplicate it.
 */
export function Filters({
  games,
  sortBy,
  onSort,
  quickFilter,
  onQuickFilter,
  onRandom,
  canRandom,
}: Props) {
  const scored = useMemo(() => games.filter((g) => g.vndb?.rating).length, [games]);

  return (
    <div className="filters">
      <label className="filter-label">Show</label>
      <select
        className="filter-select"
        value={quickFilter}
        onChange={(e) => onQuickFilter(e.target.value as QuickFilter)}
      >
        {QUICK_FILTERS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
        <optgroup label="Age Rating">
          {AGE_FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </optgroup>
      </select>

      <label className="filter-label">Sort</label>
      <select
        className="filter-select"
        value={sortBy}
        onChange={(e) => onSort(e.target.value)}
        title={scored ? `${scored} games have a VNDB score` : "No games scored yet"}
      >
        {SORTS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>

      <button
        className="filter-random"
        onClick={onRandom}
        disabled={!canRandom}
        title="Pick a random game from the current view"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M11 2h3v3M14 2l-4.5 4.5M2 4h3l6 8h3M11 14h3v-3M2 12h3l2-2.7" />
        </svg>
        <span>Random</span>
      </button>
    </div>
  );
}
