import { execFile, type ChildProcess } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface PlaytimeTrackerOptions {
  onFlush: (gameId: string, addedSeconds: number) => void | Promise<void>;
  onChange?: (active: Record<string, number>) => void;
  listProcesses?: () => Promise<Set<string> | null>;
  now?: () => number;
  pollIntervalMs?: number;
  flushIntervalMs?: number;
  graceMs?: number;
  stubThresholdMs?: number;
}

interface Session {
  gameId: string;
  exeName: string;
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

  track(gameId: string, exePath: string, child?: ChildProcess): void {
    if (this.sessions.has(gameId)) return;

    const startedAt = this.now();
    const session: Session = {
      gameId,
      exeName: path.win32.basename(exePath),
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
