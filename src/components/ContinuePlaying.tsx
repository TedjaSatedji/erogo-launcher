import type { Game } from "../types";
import { formatPlaytime, thumbSrc } from "../types";
import { favBadge, routeBadge } from "./GameCard";

interface Props {
  games: Game[];
  activeSessions: Record<string, number>;
  onSelect: (game: Game) => void;
  onLaunch: (game: Game) => void;
  onContextMenu?: (game: Game, e: React.MouseEvent) => void;
  /** Min column width, shared with the main grid so both pages match. */
  tileSize: number;
}

/**
 * "Continue playing" page: everything you have played, newest first.
 * One click on Resume relaunches, which is the whole point on a stream.
 */
export function ContinuePlaying({ games, activeSessions, onSelect, onLaunch, onContextMenu, tileSize }: Props) {
  const recent = games
    .filter((g) => !g.hidden && !g.hideFromRecent && g.lastPlayed)
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0));

  if (recent.length === 0) {
    return (
      <div className="empty">
        <h2>Nothing played yet</h2>
        <p>Games you launch show up here, newest first, ready to resume.</p>
      </div>
    );
  }

  const [lead, ...rest] = recent;
  const leadRoutes = lead?.routes ?? [];
  const leadDone = leadRoutes.filter((r) => r.done).length;

  return (
    <div className="recent-view">
      {lead && (
        <div
          className="recent-hero"
          onContextMenu={(e) => {
            if (onContextMenu) {
              e.preventDefault();
              onContextMenu(lead, e);
            }
          }}
        >
          {lead.cover && <img className="recent-hero-bg" src={lead.cover} alt="" aria-hidden="true" />}
          <div className="recent-hero-scrim" aria-hidden="true" />
          <div className="recent-hero-content">
            <button className="recent-hero-cover" onClick={() => onSelect(lead)} title={lead.title}>
              {lead.cover ? (
                <img src={thumbSrc(lead.cover)} alt="" />
              ) : (
                <div className="cover-placeholder">
                  <span>{lead.title}</span>
                </div>
              )}
              {Boolean(activeSessions[lead.id]) && <span className="playing-badge">Playing</span>}
              {favBadge(lead)}
            </button>
            <div className="recent-hero-meta">
              <div className="recent-hero-kicker">
                {Boolean(activeSessions[lead.id]) ? "Currently playing" : `Last played · ${timeAgo(lead.lastPlayed ?? 0)}`}
                {lead.vndb?.developer ? ` · ${lead.vndb.developer}` : ""}
              </div>
              <button className="recent-hero-title" onClick={() => onSelect(lead)}>
                {lead.title}
              </button>
              <div className="recent-hero-stats">
                <span>{lead.category}</span>
                {lead.playtimeSeconds ? <span>{formatPlaytime(lead.playtimeSeconds)} played</span> : null}
                {lead.playCount ? <span>{lead.playCount}× launches</span> : null}
                {leadRoutes.length > 0 ? <span>{leadDone}/{leadRoutes.length} routes</span> : null}
                {lead.personalRating ? <span>★ {lead.personalRating}/10</span> : null}
              </div>
              {lead.vndb?.description && (
                <p className="recent-hero-desc">{lead.vndb.description}</p>
              )}
              {lead.vndb?.tags && lead.vndb.tags.length > 0 && (
                <div className="recent-hero-tags">
                  {lead.vndb.tags.slice(0, 4).map((t) => (
                    <span className="tag" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              )}
              <div className="recent-hero-actions">
                <button className="btn primary" onClick={() => onLaunch(lead)}>
                  ▶ Resume
                </button>
                <button className="btn ghost" onClick={() => onSelect(lead)}>
                  Details
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {rest.length > 0 && (
        <div
          className="recent-grid"
          style={{ gridTemplateColumns: `repeat(auto-fill, ${tileSize}px)` }}
        >
          {rest.map((g) => (
            <div
              className="recent-card"
              key={g.id}
              onContextMenu={(e) => {
                if (onContextMenu) {
                  e.preventDefault();
                  onContextMenu(g, e);
                }
              }}
            >
              <button className="recent-art" onClick={() => onSelect(g)} title={g.title}>
                {g.cover ? (
                  <img src={thumbSrc(g.cover)} alt="" loading="lazy" decoding="async" />
                ) : (
                  <div className="cover-placeholder">
                    <span>{g.title}</span>
                  </div>
                )}
                <span className="shelf-play" aria-hidden="true">
                  ▶
                </span>
                {Boolean(activeSessions[g.id]) && <span className="playing-badge">Playing</span>}
                {favBadge(g)}
                {routeBadge(g)}
              </button>

              <div className="recent-info">
                <div className="recent-name">{g.title}</div>
                <div className="recent-sub">
                  {timeAgo(g.lastPlayed ?? 0)}
                  {g.playtimeSeconds ? ` · ${formatPlaytime(g.playtimeSeconds)}` : ""}
                  {g.playCount ? ` · ${g.playCount}×` : ""}
                </div>
              </div>

              <button className="recent-resume" onClick={() => onLaunch(g)}>
                ▶ Resume
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Short relative labels suit a shelf better than "3 hours ago". */
function timeAgo(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}
