import type { Game } from "../types";
import { formatPlaytime, isCoverBlurred, thumbSrc } from "../types";

interface Props {
  game: Game;
  /** Grid order; the card shows the value it sorted by so the order reads. */
  sortBy: string;
  playing?: boolean;
  focused?: boolean;
  blur18Plus?: boolean;
  onSelect: () => void;
  onLaunch?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

/** The value behind the current sort, or the category when there is none. */
function subFor(game: Game, sortBy: string): string {
  const v = game.vndb;
  switch (sortBy) {
    case "score":
      // Stored 0-100; the app shows 0-10 everywhere else, so match it.
      return v?.rating != null ? `★ ${(v.rating / 10).toFixed(1)}` : game.category;
    case "released":
      return v?.released || game.category;
    case "length": {
      const m = v?.lengthMinutes;
      if (m == null) return game.category;
      // Under an hour rounds to "~0h", which reads as broken.
      return m < 60 ? `~${Math.max(1, Math.round(m))}m` : `~${Math.round(m / 60)}h`;
    }
    case "developer":
      return v?.developer || game.category;
    case "recent":
      return game.lastPlayed
        ? new Date(game.lastPlayed).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          })
        : game.category;
    case "playtime":
      return game.playtimeSeconds ? formatPlaytime(game.playtimeSeconds) : game.category;
    default:
      return game.category;
  }
}

/** Favorite star badge, or nothing when not favorited. */
export function favBadge(game: Game) {
  if (!game.favorite) return null;
  return (
    <span className="fav-badge" aria-label="Favorite">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M8 1.3l2.06 4.18 4.61.67-3.33 3.25.79 4.59L8 11.82l-4.13 2.17.79-4.59L1.33 6.15l4.61-.67L8 1.3z" />
      </svg>
    </span>
  );
}

/** Progress on the route checklist, or nothing when the game has none. */
export function routeBadge(game: Game) {
  const routes = game.routes ?? [];
  if (routes.length === 0) return null;
  const done = routes.filter((r) => r.done).length;
  const all = done === routes.length;
  return (
    <span className={`route-badge${all ? " done" : ""}`} title={`${done}/${routes.length} routes`}>
      {all ? "✓" : `${done}/${routes.length}`}
    </span>
  );
}

export function GameCard({ game, sortBy, playing, focused, blur18Plus, onSelect, onLaunch, onContextMenu }: Props) {
  const blurred = isCoverBlurred(game, blur18Plus);
  return (
    <button
      className={`card ${focused ? "focused" : ""}`}
      onClick={onSelect}
      onDoubleClick={onLaunch}
      onContextMenu={onContextMenu}
      title={game.title}
    >
      <div className="cover">
        {game.cover ? (
          <img
            className={blurred ? "cover-blurred" : undefined}
            src={thumbSrc(game.cover)}
            alt=""
            loading="lazy"
            decoding="async"
          />
        ) : (
          // Same box as a real cover; the title itself stands in for the art.
          <div className="cover-placeholder">
            <span>{game.title}</span>
          </div>
        )}
        {playing && <span className="playing-badge">Playing</span>}
        {favBadge(game)}
        {routeBadge(game)}
      </div>
      <div className="card-meta">
        <div className="card-title">{game.title}</div>
        <div className="card-sub">{subFor(game, sortBy)}</div>
      </div>
    </button>
  );
}
