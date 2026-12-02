import { execFile, type ChildProcess } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import type { Game } from "./types";

const execFileAsync = promisify(execFile);

export interface PlaytimeTrackerOptions {
  onFlush: (gameId: string, addedSeconds: number) => void | Promise<void>;
  onChange?: (active: Record<string, number>) => void;
  listProcesses?: () => Promise<Set<string> | null>;
  terminateProcess?: (info: { exePath: string; exeName: string; pid?: number }) => Promise<boolean>;
  now?: () => number;
  pollIntervalMs?: number;
  flushIntervalMs?: number;
  graceMs?: number;
  stubThresholdMs?: number;
}

interface Session {
  gameId: string;
  exePath: string;
  exeName: string;
  pid?: number;
  startedAt: number;
  lastFlushedAt: number;
  mode: "child" | "poll";
  seenRunning: boolean;
  graceUntil: number;
}

/**
 * Queries Windows `tasklist` for running process image names (lowercased).
 * Returns null if the query fails so a transient error does not end a session.
 */
export async function listWindowsProcesses(): Promise<Set<string> | null> {
  try {
    const { stdout } = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], {
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });
    const names = new Set<string>();
    for (const line of stdout.split(/\r?\n/)) {
      const m = /^"([^"]+)"/.exec(line.trim());
      if (m?.[1]) names.add(m[1].toLowerCase());
    }
    return names;
  } catch {
    return null;
  }
}

/**
 * Matches an exe name against `tasklist` output.
 * `tasklist` truncates image names at 25 characters, so check both full and 25-char prefix.
 */
export function matchesProcessName(running: Set<string>, exeName: string): boolean {
  const lower = exeName.toLowerCase();
  if (running.has(lower)) return true;
  if (lower.length > 25 && running.has(lower.slice(0, 25))) return true;
  return false;
}

/**
 * Tracks active game sessions and flushes elapsed seconds.
 * Direct launches watch the spawned child process and fall back to process polling
 * if the child exits quickly (wrapper/stub). Locale Emulator launches always poll
 * because LEProc.exe exits immediately after injecting the locale shim.
 */
export class PlaytimeTracker {
  private readonly onFlush: PlaytimeTrackerOptions["onFlush"];
  private readonly onChange?: PlaytimeTrackerOptions["onChange"];
  private readonly listProcesses: () => Promise<Set<string> | null>;
  private readonly terminateProcess: (info: { exePath: string; exeName: string; pid?: number }) => Promise<boolean>;
  private readonly now: () => number;
  private readonly pollIntervalMs: number;
  private readonly flushIntervalMs: number;
  private readonly graceMs: number;
  private readonly stubThresholdMs: number;

  private readonly sessions = new Map<string, Session>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(opts: PlaytimeTrackerOptions) {
    this.onFlush = opts.onFlush;
    this.onChange = opts.onChange;
    this.listProcesses = opts.listProcesses ?? listWindowsProcesses;
    this.terminateProcess = opts.terminateProcess ?? terminateWindowsProcess;
    this.now = opts.now ?? (() => Date.now());
    this.pollIntervalMs = opts.pollIntervalMs ?? 10_000;
    this.flushIntervalMs = opts.flushIntervalMs ?? 30_000;
    this.graceMs = opts.graceMs ?? 20_000;
    this.stubThresholdMs = opts.stubThresholdMs ?? 5_000;
  }

  activeCount(): number {
    return this.sessions.size;
  }

  activeSessions(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, s] of this.sessions) out[id] = s.startedAt;
    return out;
  }

  /** Attaches a session for a game already running outside Erogo. Returns false if already tracked. */
  attachExternal(gameId: string, exePath: string): boolean {
    if (this.sessions.has(gameId)) return false;

    const startedAt = this.now();
    const session: Session = {
      gameId,
      exePath: normalizeWinPath(exePath),
      exeName: path.win32.basename(exePath),
      startedAt,
      lastFlushedAt: startedAt,
      mode: "poll",
      seenRunning: true,
      graceUntil: startedAt,
    };
    this.sessions.set(gameId, session);
    this.ensureTimer();
    this.onChange?.(this.activeSessions());
    return true;
  }

  track(gameId: string, exePath: string, child?: ChildProcess): void {
    if (this.sessions.has(gameId)) return;

    const startedAt = this.now();
    const session: Session = {
      gameId,
      exePath: normalizeWinPath(exePath),
      exeName: path.win32.basename(exePath),
      pid: child?.pid,
      startedAt,
      lastFlushedAt: startedAt,
      mode: child ? "child" : "poll",
      seenRunning: Boolean(child),
      graceUntil: startedAt + this.graceMs,
    };
    this.sessions.set(gameId, session);
    this.ensureTimer();
    this.onChange?.(this.activeSessions());

    if (child) {
      child.once("exit", () => {
        if (!this.sessions.has(gameId)) return;
        const elapsed = this.now() - session.startedAt;
        if (elapsed < this.stubThresholdMs) {
          // Wrapper/stub exe exited quickly; switch to polling for the real game process.
          session.mode = "poll";
          session.seenRunning = false;
          session.graceUntil = this.now() + this.graceMs;
          this.ensureTimer();
        } else {
          void this.finishSession(gameId);
        }
      });
    }
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    if (this.sessions.size === 0) {
      this.stopTimer();
      return;
    }

    this.ticking = true;
    try {
      const needsPoll = [...this.sessions.values()].some((s) => s.mode === "poll");
      const running = needsPoll ? await this.listProcesses() : null;

      for (const session of [...this.sessions.values()]) {
        if (session.mode === "poll" && running !== null) {
          if (matchesProcessName(running, session.exeName)) {
            session.seenRunning = true;
          } else if (session.seenRunning || this.now() >= session.graceUntil) {
            await this.finishSession(session.gameId);
            continue;
          }
        }

        if (session.seenRunning && this.now() - session.lastFlushedAt >= this.flushIntervalMs) {
          await this.flushSession(session);
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  async flushAll(): Promise<void> {
    const active = [...this.sessions.values()];
    this.sessions.clear();
    this.stopTimer();
    this.onChange?.({});
    for (const session of active) {
      if (session.seenRunning) {
        await this.flushSession(session);
      }
    }
  }

  async stop(gameId: string): Promise<{ ok: boolean; error?: string }> {
    const session = this.sessions.get(gameId);
    if (!session) return { ok: false, error: "Game is not running" };
    await this.terminateProcess({
      exePath: session.exePath,
      exeName: session.exeName,
      pid: session.pid,
    });
    await this.finishSession(gameId);
    return { ok: true };
  }

  private ensureTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.pollIntervalMs);
    this.timer.unref?.();
  }

  private stopTimer(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  private async flushSession(session: Session): Promise<void> {
    const now = this.now();
    const deltaSec = Math.floor((now - session.lastFlushedAt) / 1000);
    if (deltaSec <= 0) return;
    session.lastFlushedAt += deltaSec * 1000;
    await this.onFlush(session.gameId, deltaSec);
  }

  private async finishSession(gameId: string): Promise<void> {
    const session = this.sessions.get(gameId);
    if (!session) return;
    this.sessions.delete(gameId);
    if (this.sessions.size === 0) this.stopTimer();
    this.onChange?.(this.activeSessions());
    if (session.seenRunning) {
      await this.flushSession(session);
    }
  }
}

/** Validates and normalizes a manual playtime value to non-negative whole seconds. */
export function sanitizePlaytimeSeconds(seconds: unknown): number | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  return Math.max(0, Math.round(seconds));
}

/**
 * Parses human-entered playtime strings into whole seconds, or null if invalid.
 * Accepts: "12h 30m", "12h", "30m", "12:30", "12.5h", "12.5", "0".
 */
export function parsePlaytimeInput(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;

  const hm = /^(\d+(?:\.\d+)?)\s*h(?:\s*(\d+(?:\.\d+)?)\s*m)?$/.exec(s);
  if (hm) {
    const h = Number(hm[1]);
    const m = hm[2] ? Number(hm[2]) : 0;
    return sanitizePlaytimeSeconds(h * 3600 + m * 60);
  }

  const minsOnly = /^(\d+(?:\.\d+)?)\s*m$/.exec(s);
  if (minsOnly) {
    return sanitizePlaytimeSeconds(Number(minsOnly[1]) * 60);
  }

  const colon = /^(\d+):(\d{1,2})$/.exec(s);
  if (colon) {
    const h = Number(colon[1]);
    const m = Number(colon[2]);
    if (m >= 60) return null;
    return sanitizePlaytimeSeconds(h * 3600 + m * 60);
  }

  const plainHours = /^(\d+(?:\.\d+)?)$/.exec(s);
  if (plainHours) {
    return sanitizePlaytimeSeconds(Number(plainHours[1]) * 3600);
  }

  return null;
}

/** Formats a timestamp as a local calendar date key ("YYYY-MM-DD"). */
export function localDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Adds elapsed seconds into the game's local-date playtime bucket. */
export function recordDailyPlaytime(
  game: { dailyPlaytime?: Record<string, number> },
  addedSeconds: number,
  now = Date.now(),
): void {
  const sec = Math.round(addedSeconds);
  if (!Number.isFinite(sec) || sec <= 0) return;
  const key = localDateKey(now);
  if (!game.dailyPlaytime) game.dailyPlaytime = {};
  game.dailyPlaytime[key] = (game.dailyPlaytime[key] ?? 0) + sec;
}

const JUNK_EXTERNAL_EXE =
  /^(?:unins\d*|uninstall|setup|install|config|setting|settings|updater|update|crash|unitycrashhandler\d*|ue4prereq.*|dxsetup|vcredist.*)\.exe$/i;

function normalizeWinPath(p: string): string {
  return path.win32.normalize(p).toLowerCase();
}

/**
 * Queries running Windows process executable paths (lowercased, normalized).
 * Returns null if the query fails so callers can safely skip a tick.
 */
export async function listWindowsProcessPaths(): Promise<Set<string> | null> {
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        "Get-Process -ErrorAction SilentlyContinue | ForEach-Object { try { if ($_.Path) { $_.Path } } catch {} }",
      ],
      {
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        timeout: 8000,
      },
    );
    const paths = new Set<string>();
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) paths.add(normalizeWinPath(trimmed));
    }
    return paths;
  } catch {
    return null;
  }
}

/**
 * Matches running Windows executable paths against library games.
 * Checks exact exe path first, then falls back to unique workdir child exes (excluding junk/config exes).
 */
export function matchRunningGames(
  runningPaths: Set<string>,
  games: Pick<Game, "id" | "exe" | "workdir" | "hidden">[],
): { gameId: string; exePath: string }[] {
  const visible = games.filter((g) => !g.hidden);
  const workdirCount = new Map<string, number>();
  for (const g of visible) {
    if (!g.workdir) continue;
    const dir = normalizeWinPath(g.workdir);
    workdirCount.set(dir, (workdirCount.get(dir) ?? 0) + 1);
  }

  const matches: { gameId: string; exePath: string }[] = [];
  for (const g of visible) {
    if (g.exe && runningPaths.has(normalizeWinPath(g.exe))) {
      matches.push({ gameId: g.id, exePath: g.exe });
      continue;
    }

    if (!g.workdir) continue;
    const dir = normalizeWinPath(g.workdir);
    if (workdirCount.get(dir) !== 1) continue;

    const prefix = dir.endsWith("\\") ? dir : `${dir}\\`;
    for (const rp of runningPaths) {
      if (!rp.startsWith(prefix)) continue;
      const base = path.win32.basename(rp);
      if (base.endsWith(".exe") && !JUNK_EXTERNAL_EXE.test(base)) {
        matches.push({ gameId: g.id, exePath: rp });
        break;
      }
    }
  }
  return matches;
}

/**
 * Terminates a running Windows game process by exact executable path first,
 * falling back to spawned PID tree kill or image name kill.
 */
export async function terminateWindowsProcess({
  exePath,
  exeName,
  pid,
}: {
  exePath: string;
  exeName: string;
  pid?: number;
}): Promise<boolean> {
  let stopped = false;

  if (exePath) {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-WindowStyle",
          "Hidden",
          "-Command",
          "Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -and ($_.Path -ieq $env:EROGO_STOP_PATH) } catch { $false } } | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue; '1' }",
        ],
        {
          windowsHide: true,
          timeout: 8000,
          env: { ...process.env, EROGO_STOP_PATH: exePath },
        },
      );
      if (stdout.includes("1")) stopped = true;
    } catch {
      /* fall through to PID / image name */
    }
  }

  if (!stopped && typeof pid === "number" && pid > 0) {
    try {
      await execFileAsync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        timeout: 5000,
      });
      stopped = true;
    } catch {
      /* fall through to image name */
    }
  }

  if (!stopped && exeName) {
    try {
      await execFileAsync("taskkill", ["/IM", exeName, "/F"], {
        windowsHide: true,
        timeout: 5000,
      });
      stopped = true;
    } catch {
      /* process may have already exited */
    }
  }

  return stopped;
}
