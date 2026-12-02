import { useMemo, useState } from "react";
import { relativeTime } from "../lib/format";
import { computeLibraryStats, type ActivityDay, type HeatmapCell, type LibraryStats } from "../lib/stats";
import type { Game } from "../types";
import { formatPlaytime, isCoverBlurred, thumbSrc } from "../types";

interface Props {
  games: Game[];
  activeSessions?: Record<string, number>;
  blur18Plus?: boolean;
  onPick: (game: Game) => void;
  onUnhide: () => void;
}

type ActivityTab = "14d" | "12w";
type LeaderboardTab = "mostPlayed" | "recentlyPlayed" | "mostLaunched" | "highestRated";

const STATUS_LABELS: Record<string, string> = {
  completed: "Completed",
  playing: "Playing",
  on_hold: "On Hold",
  dropped: "Dropped",
};

/** Bento analytics dashboard: playtime history, completion, ratings, taste profile, and library health. */
export function StatsView({ games: allGames, activeSessions, blur18Plus, onPick, onUnhide }: Props) {
  const stats = useMemo(() => computeLibraryStats(allGames), [allGames]);
  const [activityTab, setActivityTab] = useState<ActivityTab>("14d");
  const [hoveredDay, setHoveredDay] = useState<{ date: string; seconds: number; topGame: string | null } | null>(null);
  const [lbTab, setLbTab] = useState<LeaderboardTab>(() => {
    if (stats.leaderboards.mostPlayed.length > 0) return "mostPlayed";
    if (stats.leaderboards.recentlyPlayed.length > 0) return "recentlyPlayed";
    if (stats.leaderboards.mostLaunched.length > 0) return "mostLaunched";
    if (stats.leaderboards.highestRated.length > 0) return "highestRated";
    return "mostPlayed";
  });
  const [hiddenOpen, setHiddenOpen] = useState(false);

  const activeCount = Object.keys(activeSessions ?? {}).length;

  return (
    <div className="stats-view">
      <HeroBanner stats={stats} activeCount={activeCount} blur18Plus={blur18Plus} onPick={onPick} />

      <ActivityCard
        stats={stats}
        tab={activityTab}
        onTabChange={(t) => {
          setActivityTab(t);
          setHoveredDay(null);
        }}
        hovered={hoveredDay}
        onHover={setHoveredDay}
      />

      <div className="stats-bento-2">
        <CompletionCard stats={stats} />
        <RatingsCard stats={stats} />
      </div>

      <LeaderboardCard
        stats={stats}
        tab={lbTab}
        onTabChange={setLbTab}
        blur18Plus={blur18Plus}
        onPick={onPick}
      />

      <div className="stats-bento-2">
        <TasteProfileCard stats={stats} />
        <CategoryCard stats={stats} />
      </div>

      <HealthCard
        stats={stats}
        hiddenOpen={hiddenOpen}
        onToggleHidden={() => setHiddenOpen((v) => !v)}
        onUnhide={onUnhide}
      />
    </div>
  );
}

function HeroBanner({
  stats,
  activeCount,
  blur18Plus,
  onPick,
}: {
  stats: LibraryStats;
  activeCount: number;
  blur18Plus?: boolean;
  onPick: (game: Game) => void;
}) {
  const spot = stats.spotlightGame;
  const spotCover = spot?.cover ? thumbSrc(spot.cover) : null;
  const spotBlurred = spot ? isCoverBlurred(spot, blur18Plus) : false;

  const fourthKpi =
    stats.activity.currentStreakDays > 0
      ? { label: "Current streak", value: `${stats.activity.currentStreakDays}d`, sub: `best ${stats.activity.longestStreakDays}d` }
      : stats.activity.last30DaysSeconds > 0
        ? { label: "Last 30 days", value: formatPlaytime(stats.activity.last30DaysSeconds), sub: `${stats.activity.activeDays30} active days` }
        : stats.completion.totalRoutes > 0
          ? { label: "Routes", value: `${stats.completion.doneRoutes}/${stats.completion.totalRoutes}`, sub: `${stats.completion.routePct}% cleared` }
          : { label: "Untouched", value: stats.unplayedCount, sub: `${100 - stats.playedPct}% of library` };

  return (
    <section className="stats-hero">
      {spotCover && (
        <img
          className={`stats-hero-bg${spotBlurred ? " cover-blurred" : ""}`}
          src={spotCover}
          alt=""
          aria-hidden="true"
        />
      )}
      <div className="stats-hero-scrim" aria-hidden="true" />
      <div className="stats-hero-content">
        <div className="stats-hero-main">
          <div className="stats-hero-kicker">
            {activeCount > 0 ? (
              <span className="stats-live-pill">
                <span className="stats-live-dot" aria-hidden="true" />
                {activeCount === 1 ? "1 session active" : `${activeCount} sessions active`}
              </span>
            ) : (
              "Library Overview"
            )}
          </div>
          <div className="stats-hero-headline">
            <strong className="stats-hero-time">{formatPlaytime(stats.totalPlaytimeSeconds)}</strong>
            <span className="stats-hero-time-label">total playtime</span>
          </div>
          <p className="stats-hero-sub">
            {stats.playedCount} of {stats.totalGames} games played ({stats.playedPct}%) · {stats.totalLaunches.toLocaleString()} launches
            {spot && (
              <>
                {" · Top: "}
                <button className="stats-inline-link" onClick={() => onPick(spot)}>
                  {spot.title}
                </button>
              </>
            )}
          </p>
        </div>

        <div className="stats-hero-kpis">
          <div className="stats-kpi">
            <span>Library</span>
            <strong>{stats.totalGames}</strong>
            <small>{stats.health.hiddenGames.length > 0 ? `${stats.health.hiddenGames.length} hidden` : `${stats.playedCount} played`}</small>
          </div>
          <div className="stats-kpi">
            <span>Completed</span>
            <strong>{stats.completedCount}</strong>
            <small>{stats.completion.trackedCount} tracked</small>
          </div>
          <div className="stats-kpi">
            <span>Favorites</span>
            <strong>{stats.favoritesCount}</strong>
            <small>{stats.totalGames > 0 ? `${Math.round((stats.favoritesCount / stats.totalGames) * 100)}% of library` : "—"}</small>
          </div>
          <div className="stats-kpi">
            <span>{fourthKpi.label}</span>
            <strong>{fourthKpi.value}</strong>
            <small>{fourthKpi.sub}</small>
          </div>
        </div>
      </div>
    </section>
  );
}

function ActivityCard({
  stats,
  tab,
  onTabChange,
  hovered,
  onHover,
}: {
  stats: LibraryStats;
  tab: ActivityTab;
  onTabChange: (t: ActivityTab) => void;
  hovered: { date: string; seconds: number; topGame: string | null } | null;
  onHover: (d: { date: string; seconds: number; topGame: string | null } | null) => void;
}) {
  const { activity } = stats;

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <div>
          <h3>Play Activity</h3>
          <div className="stats-activity-pills">
            <span className="stats-pill">7d: <strong>{formatPlaytime(activity.last7DaysSeconds)}</strong></span>
            <span className="stats-pill">30d: <strong>{formatPlaytime(activity.last30DaysSeconds)}</strong></span>
            {activity.currentStreakDays > 0 && (
              <span className="stats-pill">Streak: <strong>{activity.currentStreakDays}d</strong></span>
            )}
          </div>
        </div>
        <div className="stats-card-controls">
          {activity.hasActivityData && (
            <span className="stats-hover-readout">
              {hovered ? (
                <>
                  <strong>{hovered.date}</strong> · {formatPlaytime(hovered.seconds)}
                  {hovered.topGame ? ` · ${hovered.topGame}` : ""}
                </>
              ) : (
                "Hover a day for details"
              )}
            </span>
          )}
          <div className="seg-group stats-seg">
            <button
              className={`seg-btn ${tab === "14d" ? "active" : ""}`}
              onClick={() => onTabChange("14d")}
            >
              14 Days
            </button>
            <button
              className={`seg-btn ${tab === "12w" ? "active" : ""}`}
              onClick={() => onTabChange("12w")}
            >
              12 Weeks
            </button>
          </div>
        </div>
      </div>

      <div className="stats-activity-body">
        {tab === "14d" ? (
          <DailyBarChart days={activity.last14Days} maxSeconds={activity.max14DaySeconds} onHover={onHover} />
        ) : (
          <HeatmapGrid
            cells={activity.last12Weeks}
            monthLabels={activity.weekMonthLabels}
            onHover={onHover}
          />
        )}
        {!activity.hasActivityData && (
          <div className="stats-activity-empty">
            <span>Daily activity tracking is live — launch a game to populate your timeline.</span>
          </div>
        )}
      </div>
    </section>
  );
}

function DailyBarChart({
  days,
  maxSeconds,
  onHover,
}: {
  days: ActivityDay[];
  maxSeconds: number;
  onHover: (d: { date: string; seconds: number; topGame: string | null } | null) => void;
}) {
  const width = 700;
  const height = 148;
  const padTop = 14;
  const padBottom = 26;
  const plotH = height - padTop - padBottom;
  const step = width / days.length;
  const barW = 28;
  const safeMax = Math.max(60, maxSeconds);

  return (
    <svg
      className="stats-svg-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="14-day play activity bar chart"
      onMouseLeave={() => onHover(null)}
    >
      {[0.25, 0.5, 0.75, 1].map((frac) => {
        const y = padTop + plotH * (1 - frac);
        return (
          <line
            key={frac}
            x1={0}
            x2={width}
            y1={y}
            y2={y}
            className="stats-gridline"
          />
        );
      })}
      {days.map((d, i) => {
        const x = i * step + (step - barW) / 2;
        const rawH = d.seconds > 0 ? Math.max(4, (d.seconds / safeMax) * plotH) : 3;
        const y = padTop + plotH - rawH;
        const isToday = i === days.length - 1;
        return (
          <g
            key={d.dateKey}
            className="stats-bar-group"
            onMouseEnter={() => onHover({ date: d.shortDate, seconds: d.seconds, topGame: d.topGameTitle })}
          >
            <rect x={i * step} y={0} width={step} height={height} fill="transparent" />
            <rect
              x={x}
              y={y}
              width={barW}
              height={rawH}
              rx={5}
              className={d.seconds > 0 ? "stats-bar-active" : "stats-bar-idle"}
            />
            <text
              x={i * step + step / 2}
              y={height - 7}
              textAnchor="middle"
              className={`stats-axis-label${isToday ? " is-today" : ""}`}
            >
              {isToday ? "Today" : i % 2 === 0 ? d.weekday : d.shortDate.split(" ")[1]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function HeatmapGrid({
  cells,
  monthLabels,
  onHover,
}: {
  cells: HeatmapCell[];
  monthLabels: { weekIndex: number; label: string }[];
  onHover: (d: { date: string; seconds: number; topGame: string | null } | null) => void;
}) {
  const weeks: HeatmapCell[][] = [];
  for (let w = 0; w < 12; w++) {
    weeks.push(cells.slice(w * 7, w * 7 + 7));
  }
  const monthByWeek = new Map(monthLabels.map((m) => [m.weekIndex, m.label]));

  return (
    <div className="stats-heatmap-wrap" onMouseLeave={() => onHover(null)}>
      <div className="stats-heatmap-months">
        <span className="stats-heatmap-day-spacer" />
        {weeks.map((_, w) => (
          <span key={w} className="stats-heatmap-month">
            {monthByWeek.get(w) ?? ""}
          </span>
        ))}
      </div>
      <div className="stats-heatmap-body">
        <div className="stats-heatmap-days">
          <span>Sun</span>
          <span>Tue</span>
          <span>Thu</span>
          <span>Sat</span>
        </div>
        <div className="stats-heatmap-cols">
          {weeks.map((week, wi) => (
            <div className="stats-heatmap-col" key={wi}>
              {week.map((cell) => (
                <div
                  key={cell.dateKey}
                  className={`stats-heatmap-cell${cell.future ? " is-future" : ""}`}
                  data-level={cell.level}
                  title={
                    cell.future
                      ? undefined
                      : `${cell.shortDate}: ${formatPlaytime(cell.seconds)}${cell.topGameTitle ? ` (${cell.topGameTitle})` : ""}`
                  }
                  onMouseEnter={() => {
                    if (!cell.future) {
                      onHover({ date: cell.shortDate, seconds: cell.seconds, topGame: cell.topGameTitle });
                    }
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="stats-heatmap-legend">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((lvl) => (
          <span key={lvl} className="stats-heatmap-cell" data-level={lvl} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}

function CompletionCard({ stats }: { stats: LibraryStats }) {
  const { completion, totalGames, playedPct } = stats;
  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <h3>Completion & Routes</h3>
        <span className="stats-muted-meta">{completion.trackedCount}/{totalGames} tracked</span>
      </div>

      <div className="stats-completion-body">
        <div className="stats-donut-wrap">
          <svg viewBox="0 0 140 140" className="stats-donut-svg" role="img" aria-label="Completion status breakdown">
            <circle cx="70" cy="70" r={r} className="stats-donut-track" strokeWidth="16" fill="none" />
            {totalGames > 0 &&
              completion.segments.map((seg) => {
                if (seg.count <= 0) return null;
                const frac = seg.count / totalGames;
                const dash = frac * c;
                const gap = Math.max(0, c - dash);
                const el = (
                  <circle
                    key={seg.key}
                    cx="70"
                    cy="70"
                    r={r}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="16"
                    strokeDasharray={`${dash} ${gap}`}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 70 70)"
                  />
                );
                offset += dash;
                return el;
              })}
          </svg>
          <div className="stats-donut-center">
            <strong>{stats.completedCount > 0 ? stats.completedCount : `${playedPct}%`}</strong>
            <span>{stats.completedCount > 0 ? "completed" : "played"}</span>
          </div>
        </div>

        <div className="stats-legend">
          {completion.segments.map((seg) => (
            <div className="stats-legend-row" key={seg.key}>
              <span className="stats-legend-dot" style={{ background: seg.color }} />
              <span className="stats-legend-label">{seg.label}</span>
              <span className="stats-legend-val">{seg.count}</span>
              <span className="stats-legend-pct">{seg.pct}%</span>
            </div>
          ))}
        </div>
      </div>

      {completion.totalRoutes > 0 && (
        <div className="stats-route-footer">
          <div className="stats-route-head">
            <span>Route checklist progress</span>
            <strong>{completion.doneRoutes}/{completion.totalRoutes} ({completion.routePct}%)</strong>
          </div>
          <div className="stats-meter-track">
            <div className="stats-meter-fill" style={{ width: `${completion.routePct}%` }} />
          </div>
        </div>
      )}
    </section>
  );
}

function RatingsCard({ stats }: { stats: LibraryStats }) {
  const { ratings } = stats;
  const width = 340;
  const height = 148;
  const padTop = 20;
  const padBottom = 24;
  const plotH = height - padTop - padBottom;
  const step = width / 10;
  const barW = 20;

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <h3>Personal Ratings</h3>
        <div className="stats-rating-badges">
          {ratings.avgPersonalRating !== null && (
            <span className="stats-pill">Your avg: <strong>★ {ratings.avgPersonalRating}</strong></span>
          )}
          {ratings.avgVndbRating !== null && (
            <span className="stats-pill">VNDB: <strong>{ratings.avgVndbRating}</strong></span>
          )}
        </div>
      </div>

      {ratings.ratedCount === 0 ? (
        <div className="stats-card-empty">
          Rate games 1–10 in the detail panel to see your personal score distribution.
        </div>
      ) : (
        <svg className="stats-svg-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Personal ratings 1 to 10 histogram">
          {ratings.buckets.map((b, i) => {
            const x = i * step + (step - barW) / 2;
            const barH = b.count > 0 ? Math.max(6, (b.count / ratings.maxBucketCount) * plotH) : 3;
            const y = padTop + plotH - barH;
            return (
              <g key={b.score}>
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={4}
                  className={b.count > 0 ? "stats-bar-active" : "stats-bar-idle"}
                />
                {b.count > 0 && (
                  <text x={i * step + step / 2} y={y - 5} textAnchor="middle" className="stats-bar-count">
                    {b.count}
                  </text>
                )}
                <text x={i * step + step / 2} y={height - 6} textAnchor="middle" className="stats-axis-label">
                  {b.score}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

function LeaderboardCard({
  stats,
  tab,
  onTabChange,
  blur18Plus,
  onPick,
}: {
  stats: LibraryStats;
  tab: LeaderboardTab;
  onTabChange: (t: LeaderboardTab) => void;
  blur18Plus?: boolean;
  onPick: (game: Game) => void;
}) {
  const list = stats.leaderboards[tab];
  const maxVal =
    tab === "mostPlayed"
      ? Math.max(1, ...list.map((g) => g.playtimeSeconds ?? 0))
      : tab === "mostLaunched"
        ? Math.max(1, ...list.map((g) => g.playCount ?? 0))
        : 1;

  const emptyHints: Record<LeaderboardTab, string> = {
    mostPlayed: "No playtime recorded yet — launch a game to start tracking.",
    recentlyPlayed: "No recent launches recorded yet.",
    mostLaunched: "No launches recorded yet.",
    highestRated: "No personal ratings yet — score games in the detail panel.",
  };

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <h3>Leaderboards</h3>
        <div className="seg-group stats-seg">
          <button className={`seg-btn ${tab === "mostPlayed" ? "active" : ""}`} onClick={() => onTabChange("mostPlayed")}>
            Most Played
          </button>
          <button className={`seg-btn ${tab === "recentlyPlayed" ? "active" : ""}`} onClick={() => onTabChange("recentlyPlayed")}>
            Recent
          </button>
          <button className={`seg-btn ${tab === "mostLaunched" ? "active" : ""}`} onClick={() => onTabChange("mostLaunched")}>
            Most Launched
          </button>
          <button className={`seg-btn ${tab === "highestRated" ? "active" : ""}`} onClick={() => onTabChange("highestRated")}>
            Highest Rated
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="stats-card-empty">{emptyHints[tab]}</div>
      ) : (
        <div className="stats-lb-list">
          {list.map((g, idx) => {
            const blurred = isCoverBlurred(g, blur18Plus);
            const fillPct =
              tab === "mostPlayed"
                ? ((g.playtimeSeconds ?? 0) / maxVal) * 100
                : tab === "mostLaunched"
                  ? ((g.playCount ?? 0) / maxVal) * 100
                  : 0;
            const metric =
              tab === "mostPlayed"
                ? formatPlaytime(g.playtimeSeconds)
                : tab === "recentlyPlayed"
                  ? g.lastPlayed ? relativeTime(g.lastPlayed) : ""
                  : tab === "mostLaunched"
                    ? `${g.playCount ?? 0}×`
                    : `★ ${g.personalRating}/10`;
            const sub = [
              g.vndb?.developer,
              g.category,
              g.status ? STATUS_LABELS[g.status] : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <button className="stats-lb-row" key={g.id} onClick={() => onPick(g)}>
                <span className={`stats-lb-rank${idx === 0 ? " is-top" : ""}`}>#{idx + 1}</span>
                <div className="stats-lb-cover">
                  {g.cover ? (
                    <img
                      src={thumbSrc(g.cover)}
                      alt=""
                      loading="lazy"
                      className={blurred ? "cover-blurred" : undefined}
                    />
                  ) : (
                    <span>{g.title.slice(0, 2)}</span>
                  )}
                </div>
                <div className="stats-lb-info">
                  <div className="stats-lb-title">{g.title}</div>
                  <div className="stats-lb-sub">{sub}</div>
                  {fillPct > 0 && (
                    <div className="stats-lb-bar">
                      <div className="stats-lb-bar-fill" style={{ width: `${fillPct}%` }} />
                    </div>
                  )}
                </div>
                <span className="stats-lb-metric">{metric}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function TasteProfileCard({ stats }: { stats: LibraryStats }) {
  const { topDevelopers, topTags } = stats.taste;
  const maxDev = Math.max(1, ...topDevelopers.map((d) => d.count));

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <h3>Taste Profile</h3>
        <span className="stats-muted-meta">from VNDB metadata</span>
      </div>

      {topDevelopers.length === 0 && topTags.length === 0 ? (
        <div className="stats-card-empty">
          Fetch VNDB metadata in Settings to reveal your top studios and tags.
        </div>
      ) : (
        <div className="stats-taste-body">
          {topDevelopers.length > 0 && (
            <div className="stats-subblock">
              <h4>Top Studios</h4>
              <div className="stats-bars">
                {topDevelopers.map((dev, idx) => (
                  <div className={`stats-bar-row${idx === 0 ? " is-top" : ""}`} key={dev.name}>
                    <div className="stats-bar-head">
                      <span className="stats-bar-label" title={dev.name}>{dev.name}</span>
                      <span className="stats-bar-val">
                        <strong>{dev.count}</strong>
                        {dev.playtimeSeconds > 0 && <small>· {formatPlaytime(dev.playtimeSeconds)}</small>}
                      </span>
                    </div>
                    <div className="stats-bar-track">
                      <div
                        className="stats-bar-fill"
                        style={{ width: `${Math.max(2, (dev.count / maxDev) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {topTags.length > 0 && (
            <div className="stats-subblock">
              <h4>Top Tags</h4>
              <div className="stats-tag-cloud">
                {topTags.map((t) => (
                  <span className="stats-tag-pill" key={t.name}>
                    <span>{t.name}</span>
                    <small>{t.count}</small>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function CategoryCard({ stats }: { stats: LibraryStats }) {
  const maxCat = Math.max(1, ...stats.byCategory.map((c) => c.count));

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <h3>By Category</h3>
        <span className="stats-muted-meta">{stats.byCategory.length} categories</span>
      </div>

      {stats.byCategory.length === 0 ? (
        <div className="stats-card-empty">No games in your library yet.</div>
      ) : (
        <div className="stats-bars">
          {stats.byCategory.map((cat, idx) => (
            <div className={`stats-bar-row${idx === 0 ? " is-top" : ""}`} key={cat.name}>
              <div className="stats-bar-head">
                <span className="stats-bar-label" title={cat.name}>{cat.name}</span>
                <span className="stats-bar-val">
                  <strong>{cat.count}</strong>
                  <small>({cat.pct}%)</small>
                  {cat.playtimeSeconds > 0 && <small>· {formatPlaytime(cat.playtimeSeconds)}</small>}
                </span>
              </div>
              <div className="stats-bar-track">
                <div
                  className="stats-bar-fill"
                  style={{ width: `${Math.max(2, (cat.count / maxCat) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function HealthCard({
  stats,
  hiddenOpen,
  onToggleHidden,
  onUnhide,
}: {
  stats: LibraryStats;
  hiddenOpen: boolean;
  onToggleHidden: () => void;
  onUnhide: () => void;
}) {
  const { health, totalGames } = stats;
  const backlogHours = Math.round(health.estimatedBacklogMinutes / 60);

  return (
    <section className="stats-card">
      <div className="stats-card-head">
        <h3>Library Health & Backlog</h3>
        {health.backlogGameCount > 0 && (
          <span className="stats-pill">
            Est. backlog: <strong>~{backlogHours.toLocaleString()}h</strong> ({health.backlogGameCount} titles)
          </span>
        )}
      </div>

      <div className="stats-health-meters">
        <div className="stats-meter">
          <div className="stats-meter-head">
            <span>VNDB Matched</span>
            <strong>{health.vndbMatched}/{totalGames} ({health.vndbMatchedPct}%)</strong>
          </div>
          <div className="stats-meter-track">
            <div className="stats-meter-fill" style={{ width: `${health.vndbMatchedPct}%` }} />
          </div>
        </div>
        <div className="stats-meter">
          <div className="stats-meter-head">
            <span>Cover Art</span>
            <strong>{health.withCover}/{totalGames} ({health.withCoverPct}%)</strong>
          </div>
          <div className="stats-meter-track">
            <div className="stats-meter-fill" style={{ width: `${health.withCoverPct}%` }} />
          </div>
        </div>
        <div className="stats-meter">
          <div className="stats-meter-head">
            <span>Status Tracked</span>
            <strong>{health.withStatus}/{totalGames} ({health.withStatusPct}%)</strong>
          </div>
          <div className="stats-meter-track">
            <div className="stats-meter-fill" style={{ width: `${health.withStatusPct}%` }} />
          </div>
        </div>
      </div>

      {health.ageRatings.length > 0 && (
        <div className="stats-age-row">
          <span className="stats-age-label">Age ratings</span>
          <div className="stats-age-chips">
            {health.ageRatings.map((a) => (
              <span className="stats-pill" key={a.key}>
                {a.label}: <strong>{a.count}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {health.hiddenGames.length > 0 && (
        <div className="stats-hidden-drawer">
          <button className="stats-hidden-toggle" onClick={onToggleHidden} aria-expanded={hiddenOpen}>
            <span>Hidden games ({health.hiddenGames.length})</span>
            <span className="stats-chevron">{hiddenOpen ? "▾" : "▸"}</span>
          </button>
          {hiddenOpen && (
            <div className="stats-hidden-list">
              {health.hiddenGames.map((g) => (
                <div className="stats-hidden-row" key={g.id}>
                  <span className="stats-hidden-title">{g.title}</span>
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
          )}
        </div>
      )}
    </section>
  );
}
