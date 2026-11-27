import { useMemo } from "react";
import type { Game } from "../types";
import { formatPlaytime } from "../types";
import { relativeTime } from "./DetailPanel";

interface Props {
  games: Game[];
  onPick: (game: Game) => void;
  onUnhide: () => void;
}

/** Collection overview: what you have, what you actually play. */
export function StatsView({ games: allGames, onPick, onUnhide }: Props) {
  const games = useMemo(() => allGames.filter((g) => !g.hidden), [allGames]);
  const hidden = useMemo(() => allGames.filter((g) => g.hidden), [allGames]);

  const stats = useMemo(() => {
    const played = games.filter((g) => (g.playCount ?? 0) > 0);
    const totalPlays = games.reduce((sum, g) => sum + (g.playCount ?? 0), 0);
    const totalPlaytimeSeconds = games.reduce((sum, g) => sum + (g.playtimeSeconds ?? 0), 0);

    const byCategory = new Map<string, number>();
    for (const g of games) byCategory.set(g.category, (byCategory.get(g.category) ?? 0) + 1);

    const mostPlayed = [...games]
      .filter((g) => (g.playtimeSeconds ?? 0) > 0)
      .sort((a, b) => (b.playtimeSeconds ?? 0) - (a.playtimeSeconds ?? 0))
      .slice(0, 5);
    const top = [...played].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0)).slice(0, 5);
    const recent = [...played]
      .filter((g) => g.lastPlayed)
      .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
      .slice(0, 5);

    return {
      total: games.length,
      playedCount: played.length,
      unplayed: games.length - played.length,
      totalPlays,
      totalPlaytimeSeconds,
      favorites: games.filter((g) => g.favorite).length,
      withCover: games.filter((g) => g.cover).length,
      matched: games.filter((g) => g.vndbId).length,
      byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
      mostPlayed,
      top,
      recent,
    };
  }, [games]);

  const maxCat = Math.max(1, ...stats.byCategory.map(([, n]) => n));

  return (
    <div className="stats-view">
      <div className="stat-cards">
        <StatCard label="Games" value={stats.total} />
        <StatCard label="Played" value={`${stats.playedCount}`} sub={`${stats.unplayed} untouched`} />
        <StatCard label="Total launches" value={stats.totalPlays} />
        <StatCard label="Total playtime" value={formatPlaytime(stats.totalPlaytimeSeconds)} />
        <StatCard label="Favorites" value={stats.favorites} />
        <StatCard label="Cover art" value={`${stats.withCover}/${stats.total}`} />
        <StatCard label="VNDB matched" value={`${stats.matched}/${stats.total}`} />
        <StatCard label="Hidden" value={hidden.length} sub="not deleted" />
      </div>

      <section className="stats-section">
        <h3>By category</h3>
        <div className="bars">
          {stats.byCategory.map(([cat, n]) => (
            <div className="bar-row" key={cat}>
              <span className="bar-label">{cat}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${(n / maxCat) * 100}%` }} />
              </div>
              <span className="bar-value">{n}</span>
            </div>
          ))}
        </div>
      </section>

      {stats.recent.length > 0 && (
        <section className="stats-section">
          <h3>Recently played</h3>
          <div className="stat-list">
            {stats.recent.map((g) => (
              <button className="stat-row" key={g.id} onClick={() => onPick(g)}>
                <span className="stat-row-title">{g.title}</span>
                <span className="stat-row-meta">{g.lastPlayed ? relativeTime(g.lastPlayed) : ""}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {stats.mostPlayed.length > 0 && (
        <section className="stats-section">
          <h3>Most played</h3>
          <div className="stat-list">
            {stats.mostPlayed.map((g) => (
              <button className="stat-row" key={g.id} onClick={() => onPick(g)}>
                <span className="stat-row-title">{g.title}</span>
                <span className="stat-row-meta">{formatPlaytime(g.playtimeSeconds)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {stats.top.length > 0 && (
        <section className="stats-section">
          <h3>Most launched</h3>
          <div className="stat-list">
            {stats.top.map((g) => (
              <button className="stat-row" key={g.id} onClick={() => onPick(g)}>
                <span className="stat-row-title">{g.title}</span>
                <span className="stat-row-meta">{g.playCount}×</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {stats.playedCount === 0 && (
        <p className="meta-hint">No launches recorded yet — play something and this fills in.</p>
      )}

      {hidden.length > 0 && (
        <section className="stats-section">
          <h3>Hidden ({hidden.length})</h3>
          <div className="stat-list">
            {hidden.map((g) => (
              <div className="stat-row" key={g.id}>
                <span className="stat-row-title">{g.title}</span>
                <button
                  className="btn tiny"
                  onClick={async () => {
                    await window.launcher.unhide(g.id);
                    onUnhide();
                  }}
                >
                  Unhide
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}
