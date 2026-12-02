import type { AppUpdater } from "electron-updater";
import type { UpdateStatus } from "./types";

export const GITHUB_OWNER = "TedjaSatedji";
export const GITHUB_REPO = "erogo-launcher";
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const GITHUB_LATEST_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

export function releaseUrlFor(version?: string | null): string {
  const clean = (version ?? "").trim().replace(/^v/i, "");
  return clean ? `${GITHUB_RELEASES_URL}/tag/v${clean}` : `${GITHUB_RELEASES_URL}/latest`;
}

interface ParsedSemver {
  parts: [number, number, number];
  prerelease: boolean;
}

function parseSemver(raw: string): ParsedSemver | null {
  const trimmed = raw.trim().replace(/^v/i, "").split("+")[0] ?? "";
  if (!trimmed) return null;
  const dashIdx = trimmed.indexOf("-");
  const core = dashIdx >= 0 ? trimmed.slice(0, dashIdx) : trimmed;
  const prerelease = dashIdx >= 0;
  const segments = core.split(".");
  if (segments.length === 0 || segments.length > 3) return null;
  const nums: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg === undefined || !/^\d+$/.test(seg)) return null;
    nums[i] = Number(seg);
  }
  return { parts: nums, prerelease };
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    const av = a.parts[i] ?? 0;
    const bv = b.parts[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return !a.prerelease && b.prerelease;
}

export function isPortableBuild(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.PORTABLE_EXECUTABLE_DIR);
}

export function formatUpdaterError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return "Update check failed.";
  return firstLine.length > 180 ? `${firstLine.slice(0, 177)}...` : firstLine;
}

export interface UpdaterServiceOptions {
  currentVersion: string;
  isPackaged: boolean;
  portable: boolean;
  onStatusChange: (status: UpdateStatus) => void;
  prepareQuitForInstall: () => Promise<void>;
}

export class UpdaterService {
  private readonly opts: UpdaterServiceOptions;
  private status: UpdateStatus;
  private manualCheck = false;
  private autoUpdater: AppUpdater | null = null;
  private wired = false;

  constructor(opts: UpdaterServiceOptions) {
    this.opts = opts;
    this.status = {
      state: "idle",
      currentVersion: opts.currentVersion,
      portable: opts.portable,
    };
  }

  getStatus(): UpdateStatus {
    return { ...this.status };
  }

  private emit(next: UpdateStatus): UpdateStatus {
    this.status = next;
    this.opts.onStatusChange({ ...next });
    return { ...next };
  }

  private ensureWired(): AppUpdater {
    if (!this.autoUpdater) {
      // Lazy-load electron-updater so unit tests can import helpers in plain Node.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require("electron-updater") as { autoUpdater: AppUpdater };
      this.autoUpdater = mod.autoUpdater;
    }
    const updater = this.autoUpdater;
    if (!this.wired) {
      this.wired = true;
      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = true;
      updater.logger = null;

      updater.on("checking-for-update", () => {
        this.emit({
          state: "checking",
          currentVersion: this.opts.currentVersion,
          portable: false,
        });
      });

      updater.on("update-available", (info) => {
        this.emit({
          state: "available",
          currentVersion: this.opts.currentVersion,
          latestVersion: info.version,
          releaseUrl: releaseUrlFor(info.version),
          portable: false,
        });
      });

      updater.on("update-not-available", () => {
        this.emit({
          state: "not-available",
          currentVersion: this.opts.currentVersion,
          portable: false,
        });
      });

      updater.on("download-progress", (p) => {
        this.emit({
          state: "downloading",
          currentVersion: this.opts.currentVersion,
          latestVersion: this.status.latestVersion ?? null,
          progress: Math.min(100, Math.max(0, Math.round(p.percent))),
          releaseUrl: this.status.releaseUrl ?? null,
          portable: false,
        });
      });

      updater.on("update-downloaded", (info) => {
        this.emit({
          state: "downloaded",
          currentVersion: this.opts.currentVersion,
          latestVersion: info.version,
          progress: 100,
          releaseUrl: releaseUrlFor(info.version),
          portable: false,
        });
      });

      updater.on("error", (err) => {
        if (this.manualCheck || this.status.state === "downloading") {
          this.emit({
            state: "error",
            currentVersion: this.opts.currentVersion,
            latestVersion: this.status.latestVersion ?? null,
            releaseUrl: this.status.releaseUrl ?? null,
            portable: false,
            error: formatUpdaterError(err),
          });
        } else {
          this.emit({
            state: "idle",
            currentVersion: this.opts.currentVersion,
            portable: false,
          });
        }
      });
    }
    return updater;
  }

  async checkForUpdates(manual = false): Promise<UpdateStatus> {
    if (this.status.state === "checking" || this.status.state === "downloading") {
      return this.getStatus();
    }

    this.manualCheck = manual;

    if (!this.opts.isPackaged) {
      if (manual) {
        return this.emit({
          state: "unsupported",
          currentVersion: this.opts.currentVersion,
          portable: this.opts.portable,
          error: "Auto-updates are only available in packaged builds.",
        });
      }
      return this.getStatus();
    }

    if (this.opts.portable) {
      this.emit({
        state: "checking",
        currentVersion: this.opts.currentVersion,
        portable: true,
      });
      try {
        const res = await fetch(GITHUB_LATEST_API, {
          headers: {
            Accept: "application/vnd.github+json",
            "User-Agent": GITHUB_REPO,
          },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) {
          throw new Error(`GitHub returned HTTP ${res.status}`);
        }
        const data = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
        const tagName = typeof data.tag_name === "string" ? data.tag_name : "";
        const htmlUrl = typeof data.html_url === "string" ? data.html_url : "";
        if (tagName && isNewerVersion(tagName, this.opts.currentVersion)) {
          return this.emit({
            state: "available",
            currentVersion: this.opts.currentVersion,
            latestVersion: tagName.replace(/^v/i, ""),
            releaseUrl: htmlUrl || releaseUrlFor(tagName),
            portable: true,
          });
        }
        return this.emit({
          state: "not-available",
          currentVersion: this.opts.currentVersion,
          portable: true,
        });
      } catch (err) {
        if (manual) {
          return this.emit({
            state: "error",
            currentVersion: this.opts.currentVersion,
            portable: true,
            error: formatUpdaterError(err),
          });
        }
        return this.emit({
          state: "idle",
          currentVersion: this.opts.currentVersion,
          portable: true,
        });
      }
    }

    const updater = this.ensureWired();
    try {
      await updater.checkForUpdates();
    } catch (err) {
      if (manual) {
        return this.emit({
          state: "error",
          currentVersion: this.opts.currentVersion,
          portable: false,
          error: formatUpdaterError(err),
        });
      }
      return this.emit({
        state: "idle",
        currentVersion: this.opts.currentVersion,
        portable: false,
      });
    }
    return this.getStatus();
  }

  async downloadUpdate(): Promise<UpdateStatus> {
    if (!this.opts.isPackaged || this.opts.portable || this.status.state !== "available") {
      return this.getStatus();
    }
    const updater = this.ensureWired();
    this.emit({
      ...this.status,
      state: "downloading",
      progress: 0,
    });
    try {
      await updater.downloadUpdate();
    } catch (err) {
      return this.emit({
        state: "error",
        currentVersion: this.opts.currentVersion,
        latestVersion: this.status.latestVersion ?? null,
        releaseUrl: this.status.releaseUrl ?? null,
        portable: false,
        error: formatUpdaterError(err),
      });
    }
    return this.getStatus();
  }

  async installUpdate(): Promise<void> {
    if (!this.opts.isPackaged || this.opts.portable || this.status.state !== "downloaded") {
      return;
    }
    const updater = this.ensureWired();
    await this.opts.prepareQuitForInstall();
    updater.quitAndInstall(false, true);
  }
}
