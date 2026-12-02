import { effectiveAgeRating, type AgeRating, type Game } from "../types";

export interface DailyGameSlice {
  id: string;
  title: string;
  seconds: number;
}

export interface ActivityDay {
  dateKey: string;
  weekday: string;
  shortDate: string;
  seconds: number;
  topGameTitle: string | null;
  games: DailyGameSlice[];
}

export interface HeatmapCell {
  dateKey: string;
  shortDate: string;
  seconds: number;
  level: 0 | 1 | 2 | 3 | 4;
  topGameTitle: string | null;
  future: boolean;
}

export interface HeatmapWeekLabel {
  weekIndex: number;
  label: string;
}

export interface ActivityStats {
  last14Days: ActivityDay[];
  last12Weeks: HeatmapCell[];
  weekMonthLabels: HeatmapWeekLabel[];
  max14DaySeconds: number;
  last7DaysSeconds: number;
  last30DaysSeconds: number;
  activeDays30: number;
  currentStreakDays: number;
  longestStreakDays: number;
  hasActivityData: boolean;
}

export interface CompletionSegment {
  key: "completed" | "playing" | "on_hold" | "dropped" | "unset";
  label: string;
  count: number;
  pct: number;
  color: string;
}

export interface CompletionStats {
  segments: CompletionSegment[];
  trackedCount: number;
  totalRoutes: number;
  doneRoutes: number;
  gamesWithRoutes: number;
  routePct: number;
}

export interface RatingBucket {
  score: number;
  count: number;
}

export interface RatingStats {
  buckets: RatingBucket[];
  maxBucketCount: number;
  ratedCount: number;
  avgPersonalRating: number | null;
  avgVndbRating: number | null;
  vndbRatedCount: number;
}

export interface DeveloperStat {
  name: string;
  count: number;
  playtimeSeconds: number;
}

export interface TagStat {
  name: string;
  count: number;
}

export interface CategoryStat {
  name: string;
  count: number;
  pct: number;
  playtimeSeconds: number;
}

export interface AgeRatingStat {
  key: AgeRating | "unrated";
  label: string;
  count: number;
}

export interface HealthStats {
  withCover: number;
  withCoverPct: number;
  vndbMatched: number;
  vndbMatchedPct: number;
  withStatus: number;
  withStatusPct: number;
  estimatedBacklogMinutes: number;
  backlogGameCount: number;
  ageRatings: AgeRatingStat[];
  hiddenGames: Game[];
}

export interface LeaderboardStats {
  mostPlayed: Game[];
  recentlyPlayed: Game[];
  mostLaunched: Game[];
  highestRated: Game[];
}

export interface LibraryStats {
  totalGames: number;
  playedCount: number;
  unplayedCount: number;
  playedPct: number;
  totalPlaytimeSeconds: number;
  totalLaunches: number;
  favoritesCount: number;
  completedCount: number;
  spotlightGame: Game | null;
  activity: ActivityStats;
  completion: CompletionStats;
  ratings: RatingStats;
  leaderboards: LeaderboardStats;
  taste: {
    topDevelopers: DeveloperStat[];
    topTags: TagStat[];
  };
  byCategory: CategoryStat[];
  health: HealthStats;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function localDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dateAtMidnight(ts: number, deltaDays = 0): Date {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + deltaDays);
  return d;
}

function formatShortDate(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

function intensityLevel(seconds: number, maxSeconds: number): 0 | 1 | 2 | 3 | 4 {
  if (seconds <= 0 || maxSeconds <= 0) return 0;
  const ratio = seconds / maxSeconds;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

const AGE_ORDER: { key: AgeRating | "unrated"; label: string }[] = [
  { key: "18+", label: "18+" },
  { key: "17+", label: "17+" },
  { key: "15+", label: "15+" },
  { key: "12+", label: "12+" },
  { key: "all", label: "All Ages" },
  { key: "unrated", label: "Unrated" },
];

export function computeLibraryStats(allGames: Game[], now = Date.now()): LibraryStats {
  const games = allGames.filter((g) => !g.hidden);
  const hiddenGames = allGames.filter((g) => g.hidden);
  const totalGames = games.length;

  const playedGames = games.filter((g) => (g.playCount ?? 0) > 0 || (g.playtimeSeconds ?? 0) > 0);
  const playedCount = playedGames.length;
  const unplayedCount = totalGames - playedCount;
  const totalPlaytimeSeconds = games.reduce((sum, g) => sum + (g.playtimeSeconds ?? 0), 0);
  const totalLaunches = games.reduce((sum, g) => sum + (g.playCount ?? 0), 0);
  const favoritesCount = games.filter((g) => g.favorite).length;
  const completedCount = games.filter((g) => g.status === "completed").length;

  const spotlightGame =
    [...games]
      .filter((g) => (g.playtimeSeconds ?? 0) > 0 || (g.playCount ?? 0) > 0 || g.lastPlayed)
      .sort(
        (a, b) =>
          (b.playtimeSeconds ?? 0) - (a.playtimeSeconds ?? 0) ||
          (b.playCount ?? 0) - (a.playCount ?? 0) ||
          (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0),
      )[0] ?? null;

  // --- Daily Playtime Aggregation ---
  const dailyMap = new Map<string, { seconds: number; games: DailyGameSlice[] }>();
  for (const g of games) {
    if (!g.dailyPlaytime) continue;
    for (const [dateKey, rawSec] of Object.entries(g.dailyPlaytime)) {
      if (typeof rawSec !== "number" || !Number.isFinite(rawSec) || rawSec <= 0) continue;
      let entry = dailyMap.get(dateKey);
      if (!entry) {
        entry = { seconds: 0, games: [] };
        dailyMap.set(dateKey, entry);
      }
      entry.seconds += rawSec;
      entry.games.push({ id: g.id, title: g.title, seconds: rawSec });
    }
  }
  for (const entry of dailyMap.values()) {
    entry.games.sort((a, b) => b.seconds - a.seconds);
  }

  const last14Days: ActivityDay[] = [];
  let max14DaySeconds = 0;
  for (let delta = -13; delta <= 0; delta++) {
    const d = dateAtMidnight(now, delta);
    const dateKey = localDateKey(d.getTime());
    const entry = dailyMap.get(dateKey);
    const seconds = entry?.seconds ?? 0;
    if (seconds > max14DaySeconds) max14DaySeconds = seconds;
    last14Days.push({
      dateKey,
      weekday: WEEKDAYS[d.getDay()] ?? "",
      shortDate: formatShortDate(d),
      seconds,
      topGameTitle: entry?.games[0]?.title ?? null,
      games: entry?.games ?? [],
    });
  }

  let last7DaysSeconds = 0;
  let last30DaysSeconds = 0;
  let activeDays30 = 0;
  for (let delta = -29; delta <= 0; delta++) {
    const key = localDateKey(dateAtMidnight(now, delta).getTime());
    const sec = dailyMap.get(key)?.seconds ?? 0;
    last30DaysSeconds += sec;
    if (sec > 0) activeDays30 += 1;
    if (delta >= -6) last7DaysSeconds += sec;
  }

  // 12-week Sun-Sat heatmap ending at the Saturday of the current week
  const todayMidnight = dateAtMidnight(now, 0);
  const todayKey = localDateKey(todayMidnight.getTime());
  const todayDow = todayMidnight.getDay(); // 0=Sun..6=Sat
  const endSaturday = dateAtMidnight(now, 6 - todayDow);
  const startSunday = new Date(endSaturday);
  startSunday.setDate(endSaturday.getDate() - 83);

  let maxHeatmapSeconds = 0;
  const rawHeatmapDates: { d: Date; key: string; sec: number; future: boolean; topTitle: string | null }[] = [];
  for (let i = 0; i < 84; i++) {
    const d = new Date(startSunday);
    d.setDate(startSunday.getDate() + i);
    const key = localDateKey(d.getTime());
    const future = key > todayKey;
    const entry = future ? undefined : dailyMap.get(key);
    const sec = entry?.seconds ?? 0;
    if (sec > maxHeatmapSeconds) maxHeatmapSeconds = sec;
    rawHeatmapDates.push({
      d,
      key,
      sec,
      future,
      topTitle: entry?.games[0]?.title ?? null,
    });
  }

  const last12Weeks: HeatmapCell[] = rawHeatmapDates.map((item) => ({
    dateKey: item.key,
    shortDate: formatShortDate(item.d),
    seconds: item.sec,
    level: item.future ? 0 : intensityLevel(item.sec, maxHeatmapSeconds),
    topGameTitle: item.topTitle,
    future: item.future,
  }));

  const weekMonthLabels: HeatmapWeekLabel[] = [];
  let lastMonth = -1;
  for (let w = 0; w < 12; w++) {
    const firstDayOfWeek = rawHeatmapDates[w * 7]?.d;
    if (!firstDayOfWeek) continue;
    const m = firstDayOfWeek.getMonth();
    if (m !== lastMonth) {
      weekMonthLabels.push({ weekIndex: w, label: MONTHS[m] ?? "" });
      lastMonth = m;
    }
  }

  // Streaks
  let currentStreakDays = 0;
  const todaySec = dailyMap.get(todayKey)?.seconds ?? 0;
  let streakOffset = todaySec > 0 ? 0 : -1;
  while (streakOffset >= -3650) {
    const k = localDateKey(dateAtMidnight(now, streakOffset).getTime());
    if ((dailyMap.get(k)?.seconds ?? 0) > 0) {
      currentStreakDays++;
      streakOffset--;
    } else {
      break;
    }
  }

  let longestStreakDays = 0;
  const sortedActiveKeys = [...dailyMap.entries()]
    .filter(([, v]) => v.seconds > 0)
    .map(([k]) => k)
    .sort();
  let run = 0;
  let prevTime: number | null = null;
  for (const k of sortedActiveKeys) {
    const [y, m, day] = k.split("-").map(Number);
    const t = new Date(y!, m! - 1, day!).getTime();
    if (prevTime !== null && Math.round((t - prevTime) / 86_400_000) === 1) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
    prevTime = t;
  }

  // --- Completion & Routes ---
  const statusCounts = {
    completed: 0,
    playing: 0,
    on_hold: 0,
    dropped: 0,
    unset: 0,
  };
  let totalRoutes = 0;
  let doneRoutes = 0;
  let gamesWithRoutes = 0;

  for (const g of games) {
    if (g.status && g.status in statusCounts) {
      statusCounts[g.status]++;
    } else {
      statusCounts.unset++;
    }
    const routes = g.routes ?? [];
    if (routes.length > 0) {
      gamesWithRoutes++;
      totalRoutes += routes.length;
      doneRoutes += routes.filter((r) => r.done).length;
    }
  }

  const segments: CompletionSegment[] = [
    { key: "completed", label: "Completed", count: statusCounts.completed, pct: pct(statusCounts.completed, totalGames), color: "#3fc380" },
    { key: "playing", label: "Playing", count: statusCounts.playing, pct: pct(statusCounts.playing, totalGames), color: "var(--accent)" },
    { key: "on_hold", label: "On Hold", count: statusCounts.on_hold, pct: pct(statusCounts.on_hold, totalGames), color: "#e5a93c" },
    { key: "dropped", label: "Dropped", count: statusCounts.dropped, pct: pct(statusCounts.dropped, totalGames), color: "#e06c75" },
    { key: "unset", label: "Unset", count: statusCounts.unset, pct: pct(statusCounts.unset, totalGames), color: "color-mix(in srgb, var(--text-dim) 32%, transparent)" },
  ];

  // --- Personal Ratings ---
  const scoreCounts = new Array<number>(10).fill(0);
  let ratedCount = 0;
  let personalSum = 0;
  let vndbRatedCount = 0;
  let vndbSum = 0;

  for (const g of games) {
    if (typeof g.personalRating === "number" && g.personalRating >= 1 && g.personalRating <= 10) {
      const idx = Math.round(g.personalRating) - 1;
      scoreCounts[idx] = (scoreCounts[idx] ?? 0) + 1;
      ratedCount++;
      personalSum += g.personalRating;
    }
    if (typeof g.vndb?.rating === "number" && Number.isFinite(g.vndb.rating)) {
      vndbRatedCount++;
      vndbSum += g.vndb.rating;
    }
  }

  const buckets: RatingBucket[] = scoreCounts.map((count, i) => ({ score: i + 1, count }));
  const maxBucketCount = Math.max(1, ...scoreCounts);

  // --- Leaderboards ---
  const mostPlayed = [...games]
    .filter((g) => (g.playtimeSeconds ?? 0) > 0)
    .sort((a, b) => (b.playtimeSeconds ?? 0) - (a.playtimeSeconds ?? 0))
    .slice(0, 8);

  const recentlyPlayed = [...games]
    .filter((g) => Boolean(g.lastPlayed))
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
    .slice(0, 8);

  const mostLaunched = [...games]
    .filter((g) => (g.playCount ?? 0) > 0)
    .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
    .slice(0, 8);

  const highestRated = [...games]
    .filter((g) => typeof g.personalRating === "number" && g.personalRating >= 1)
    .sort(
      (a, b) =>
        (b.personalRating ?? 0) - (a.personalRating ?? 0) ||
        (b.vndb?.rating ?? 0) - (a.vndb?.rating ?? 0) ||
        (b.playtimeSeconds ?? 0) - (a.playtimeSeconds ?? 0),
    )
    .slice(0, 8);

  // --- Taste Profile ---
  const devMap = new Map<string, { count: number; playtimeSeconds: number }>();
  const tagMap = new Map<string, number>();

  for (const g of games) {
    const dev = g.vndb?.developer?.trim();
    if (dev) {
      const cur = devMap.get(dev) ?? { count: 0, playtimeSeconds: 0 };
      cur.count += 1;
      cur.playtimeSeconds += g.playtimeSeconds ?? 0;
      devMap.set(dev, cur);
    }
    for (const tag of g.vndb?.tags ?? []) {
      const clean = tag.trim();
      if (clean) tagMap.set(clean, (tagMap.get(clean) ?? 0) + 1);
    }
  }

  const topDevelopers: DeveloperStat[] = [...devMap.entries()]
    .map(([name, info]) => ({ name, count: info.count, playtimeSeconds: info.playtimeSeconds }))
    .sort((a, b) => b.count - a.count || b.playtimeSeconds - a.playtimeSeconds || a.name.localeCompare(b.name))
    .slice(0, 6);

  const topTags: TagStat[] = [...tagMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 12);

  // --- Categories ---
  const catMap = new Map<string, { count: number; playtimeSeconds: number }>();
  for (const g of games) {
    const cur = catMap.get(g.category) ?? { count: 0, playtimeSeconds: 0 };
    cur.count += 1;
    cur.playtimeSeconds += g.playtimeSeconds ?? 0;
    catMap.set(g.category, cur);
  }
  const byCategory: CategoryStat[] = [...catMap.entries()]
    .map(([name, info]) => ({
      name,
      count: info.count,
      pct: pct(info.count, totalGames),
      playtimeSeconds: info.playtimeSeconds,
    }))
    .sort((a, b) => b.count - a.count || b.playtimeSeconds - a.playtimeSeconds || a.name.localeCompare(b.name));

  // --- Library Health & Backlog ---
  const withCover = games.filter((g) => Boolean(g.cover)).length;
  const vndbMatched = games.filter((g) => Boolean(g.vndbId)).length;
  const withStatus = totalGames - statusCounts.unset;

  let estimatedBacklogMinutes = 0;
  let backlogGameCount = 0;
  const ageCounts = new Map<AgeRating | "unrated", number>();

  for (const g of games) {
    if (g.status !== "completed" && g.status !== "dropped" && typeof g.vndb?.lengthMinutes === "number" && g.vndb.lengthMinutes > 0) {
      estimatedBacklogMinutes += g.vndb.lengthMinutes;
      backlogGameCount++;
    }
    const rating = effectiveAgeRating(g) ?? "unrated";
    ageCounts.set(rating, (ageCounts.get(rating) ?? 0) + 1);
  }

  const ageRatings: AgeRatingStat[] = AGE_ORDER
    .map(({ key, label }) => ({ key, label, count: ageCounts.get(key) ?? 0 }))
    .filter((a) => a.count > 0);

  return {
    totalGames,
    playedCount,
    unplayedCount,
    playedPct: pct(playedCount, totalGames),
    totalPlaytimeSeconds,
    totalLaunches,
    favoritesCount,
    completedCount,
    spotlightGame,
    activity: {
      last14Days,
      last12Weeks,
      weekMonthLabels,
      max14DaySeconds,
      last7DaysSeconds,
      last30DaysSeconds,
      activeDays30,
      currentStreakDays,
      longestStreakDays,
      hasActivityData: dailyMap.size > 0,
    },
    completion: {
      segments,
      trackedCount: withStatus,
      totalRoutes,
      doneRoutes,
      gamesWithRoutes,
      routePct: pct(doneRoutes, totalRoutes),
    },
    ratings: {
      buckets,
      maxBucketCount,
      ratedCount,
      avgPersonalRating: ratedCount > 0 ? Number((personalSum / ratedCount).toFixed(1)) : null,
      avgVndbRating: vndbRatedCount > 0 ? Number((vndbSum / vndbRatedCount).toFixed(1)) : null,
      vndbRatedCount,
    },
    leaderboards: {
      mostPlayed,
      recentlyPlayed,
      mostLaunched,
      highestRated,
    },
    taste: {
      topDevelopers,
      topTags,
    },
    byCategory,
    health: {
      withCover,
      withCoverPct: pct(withCover, totalGames),
      vndbMatched,
      vndbMatchedPct: pct(vndbMatched, totalGames),
      withStatus,
      withStatusPct: pct(withStatus, totalGames),
      estimatedBacklogMinutes,
      backlogGameCount,
      ageRatings,
      hiddenGames,
    },
  };
}
