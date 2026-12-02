import { randomUUID } from "node:crypto";
import net, { type Socket } from "node:net";
import path from "node:path";
import type { DiscordRpcStatus, Game } from "./types";

export const OP_HANDSHAKE = 0;
export const OP_FRAME = 1;
export const OP_CLOSE = 2;
export const OP_PING = 3;
export const OP_PONG = 4;

export const EXPLICIT_SEXUAL_THRESHOLD = 0.8;
export const DEFAULT_DISCORD_CLIENT_ID = "1577635523181281340";

export interface DiscordActivity {
  details: string;
  state?: string;
  timestamps?: { start: number };
  assets?: { large_image?: string; large_text?: string };
  buttons?: { label: string; url: string }[];
}

export interface DiscordFrame {
  opcode: number;
  data: unknown;
}

/** Encodes a Discord IPC frame: 4-byte LE opcode + 4-byte LE payload length + UTF-8 JSON. */
export function encodeFrame(opcode: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const out = Buffer.allocUnsafe(8 + body.length);
  out.writeUInt32LE(opcode >>> 0, 0);
  out.writeUInt32LE(body.length >>> 0, 4);
  body.copy(out, 8);
  return out;
}

/** Decodes as many complete Discord IPC frames as are available in `buf`. */
export function decodeFrames(buf: Buffer): { frames: DiscordFrame[]; rest: Buffer } {
  const frames: DiscordFrame[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const opcode = buf.readUInt32LE(offset);
    const len = buf.readUInt32LE(offset + 4);
    if (offset + 8 + len > buf.length) break;
    const raw = buf.subarray(offset + 8, offset + 8 + len).toString("utf8");
    let data: unknown = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    frames.push({ opcode, data });
    offset += 8 + len;
  }
  return { frames, rest: buf.subarray(offset) };
}

export function isValidClientId(id: string | undefined | null): boolean {
  return /^\d{17,20}$/.test((id ?? "").trim());
}

export function isExplicitForDiscord(game: Pick<Game, "ageRating" | "vndb">): boolean {
  const sexual = game.vndb?.imageSexual;
  if (typeof sexual === "number" && sexual >= EXPLICIT_SEXUAL_THRESHOLD) return true;
  return (game.ageRating ?? game.vndb?.ageRating ?? null) === "18+";
}

export function clampDiscordText(text: string, max = 128): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

export function buildDiscordActivity(
  game: Game,
  startedAtMs: number,
  hide18Plus: boolean,
): DiscordActivity {
  const startSec = Math.floor(startedAtMs / 1000);
  if (hide18Plus && isExplicitForDiscord(game)) {
    return {
      details: "Playing a Visual Novel",
      timestamps: { start: startSec },
    };
  }

  let details = clampDiscordText(game.title || "Visual Novel");
  if (details.length < 2) details = "Visual Novel";

  const dev = game.vndb?.developer?.trim();
  const state = dev ? clampDiscordText(`by ${dev}`) : undefined;

  const buttons =
    game.vndbId && /^v\d+$/i.test(game.vndbId)
      ? [{ label: "View on VNDB", url: `https://vndb.org/${game.vndbId}` }]
      : undefined;

  const coverUrl = game.vndb?.coverUrl;
  const assets =
    typeof coverUrl === "string" && /^https:\/\//i.test(coverUrl) && coverUrl.length <= 256
      ? { large_image: coverUrl, large_text: details }
      : undefined;

  return {
    details,
    ...(state ? { state } : {}),
    timestamps: { start: startSec },
    ...(assets ? { assets } : {}),
    ...(buttons ? { buttons } : {}),
  };
}

function defaultPipePaths(): string[] {
  if (process.platform === "win32") {
    return Array.from({ length: 10 }, (_, i) => `\\\\.\\pipe\\discord-ipc-${i}`);
  }
  const base =
    process.env.XDG_RUNTIME_DIR ||
    process.env.TMPDIR ||
    process.env.TMP ||
    process.env.TEMP ||
    "/tmp";
  return Array.from({ length: 10 }, (_, i) => path.join(base, `discord-ipc-${i}`));
}

export interface DiscordRpcClientOptions {
  onStatusChange?: (status: DiscordRpcStatus) => void;
  pipePaths?: string[];
  retryIntervalMs?: number;
}

/**
 * Minimal zero-dependency Discord Rich Presence client speaking Discord's local IPC pipe.
 */
export class DiscordRpcClient {
  private readonly onStatusChange?: (status: DiscordRpcStatus) => void;
  private readonly pipePaths: string[];
  private readonly retryIntervalMs: number;

  private enabled = false;
  private clientId = "";
  private socket: Socket | null = null;
  private connecting = false;
  private ready = false;
  private destroyed = false;
  private rxBuffer: Buffer = Buffer.alloc(0);
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private currentActivity: DiscordActivity | null = null;
  private lastStatusKey = "";

  constructor(opts: DiscordRpcClientOptions = {}) {
    this.onStatusChange = opts.onStatusChange;
    this.pipePaths = opts.pipePaths ?? defaultPipePaths();
    this.retryIntervalMs = opts.retryIntervalMs ?? 15_000;
  }

  getStatus(): DiscordRpcStatus {
    if (!this.enabled) return { state: "disabled", gameTitle: null };
    if (!isValidClientId(this.clientId)) return { state: "no-client-id", gameTitle: null };
    if (this.ready) return { state: "connected", gameTitle: this.currentActivity?.details ?? null };
    return { state: "disconnected", gameTitle: null };
  }

  configure(opts: { enabled: boolean; clientId: string }): void {
    if (this.destroyed) return;
    const nextEnabled = Boolean(opts.enabled);
    const nextClientId = (opts.clientId ?? "").trim();
    const idChanged = nextClientId !== this.clientId;

    this.enabled = nextEnabled;
    this.clientId = nextClientId;

    if (!this.enabled || !isValidClientId(this.clientId)) {
      this.clearRetry();
      this.closeSocket(true);
      this.emitStatus();
      return;
    }

    if (idChanged && (this.socket || this.connecting)) {
      this.clearRetry();
      this.closeSocket(true);
    }

    if (!this.socket && !this.connecting) {
      this.connectNext(0);
    }
    this.emitStatus();
  }

  setActivity(activity: DiscordActivity | null): void {
    this.currentActivity = activity;
    if (this.ready && this.socket && !this.socket.destroyed) {
      this.sendActivity(activity);
    }
    this.emitStatus();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearRetry();
    this.closeSocket(true);
  }

  private emitStatus(): void {
    const status = this.getStatus();
    const key = `${status.state}:${status.gameTitle ?? ""}`;
    if (key === this.lastStatusKey) return;
    this.lastStatusKey = key;
    this.onStatusChange?.(status);
  }

  private clearRetry(): void {
    if (!this.retryTimer) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private scheduleRetry(): void {
    if (this.destroyed || !this.enabled || !isValidClientId(this.clientId) || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.destroyed && this.enabled && isValidClientId(this.clientId) && !this.socket && !this.connecting) {
        this.connectNext(0);
      }
    }, this.retryIntervalMs);
    this.retryTimer.unref?.();
  }

  private closeSocket(clearPresence: boolean): void {
    const sock = this.socket;
    const wasReady = this.ready;
    this.socket = null;
    this.connecting = false;
    this.ready = false;
    this.rxBuffer = Buffer.alloc(0);

    if (!sock) return;
    try {
      if (clearPresence && wasReady && !sock.destroyed) {
        sock.write(
          encodeFrame(OP_FRAME, {
            cmd: "SET_ACTIVITY",
            args: { pid: process.pid },
            nonce: randomUUID(),
          }),
        );
      }
      sock.end();
      sock.destroy();
    } catch {
      /* ignore teardown errors */
    }
  }

  private connectNext(index: number): void {
    if (this.destroyed || !this.enabled || !isValidClientId(this.clientId)) {
      this.connecting = false;
      return;
    }
    if (index >= this.pipePaths.length) {
      this.connecting = false;
      this.ready = false;
      this.emitStatus();
      this.scheduleRetry();
      return;
    }

    const pipe = this.pipePaths[index]!;
    this.connecting = true;
    let opened = false;
    let failed = false;

    const sock = net.createConnection(pipe);

    sock.on("error", () => {
      if (failed) return;
      failed = true;
      try {
        sock.destroy();
      } catch {
        /* ignore */
      }
      if (!opened) {
        if (this.socket === sock) this.socket = null;
        this.connectNext(index + 1);
      } else {
        this.handleDisconnect(sock);
      }
    });

    sock.on("connect", () => {
      if (this.destroyed || !this.enabled || !isValidClientId(this.clientId)) {
        sock.destroy();
        return;
      }
      opened = true;
      this.connecting = false;
      this.socket = sock;
      this.rxBuffer = Buffer.alloc(0);
      try {
        sock.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: this.clientId }));
      } catch {
        this.handleDisconnect(sock);
      }
    });

    sock.on("data", (chunk: Buffer) => {
      if (this.socket !== sock) return;
      this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
      const { frames, rest } = decodeFrames(this.rxBuffer);
      this.rxBuffer = rest;
      for (const frame of frames) {
        this.handleFrame(sock, frame);
      }
    });

    sock.on("close", () => {
      if (!opened) return;
      this.handleDisconnect(sock);
    });
  }

  private handleDisconnect(sock: Socket): void {
    if (this.socket !== sock && this.socket !== null) return;
    this.socket = null;
    this.connecting = false;
    this.ready = false;
    this.rxBuffer = Buffer.alloc(0);
    this.emitStatus();
    this.scheduleRetry();
  }

  private handleFrame(sock: Socket, frame: DiscordFrame): void {
    if (frame.opcode === OP_PING) {
      try {
        sock.write(encodeFrame(OP_PONG, frame.data ?? {}));
      } catch {
        /* ignore */
      }
      return;
    }
    if (frame.opcode === OP_CLOSE) {
      sock.destroy();
      return;
    }
    if (frame.opcode === OP_FRAME && frame.data && typeof frame.data === "object") {
      const msg = frame.data as { cmd?: string; evt?: string };
      if (msg.cmd === "DISPATCH" && msg.evt === "READY") {
        this.ready = true;
        this.clearRetry();
        if (this.currentActivity) {
          this.sendActivity(this.currentActivity);
        }
        this.emitStatus();
      }
    }
  }

  private sendActivity(activity: DiscordActivity | null): void {
    if (!this.socket || this.socket.destroyed) return;
    const args = activity ? { pid: process.pid, activity } : { pid: process.pid };
    try {
      this.socket.write(
        encodeFrame(OP_FRAME, {
          cmd: "SET_ACTIVITY",
          args,
          nonce: randomUUID(),
        }),
      );
    } catch {
      /* socket close handler will clean up */
    }
  }
}
