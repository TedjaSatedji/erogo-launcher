import { useState } from "react";
import type { DiscordRpcStatus, Game, RootScanMode, Settings, SkippedFolder, UpdateStatus } from "../types";

interface Props {
  settings: Settings;
  games: Game[];
  offlineRoots: string[];
  skippedFolders: SkippedFolder[];
  scanNotice: string | null;
  scanning: boolean;
  fetching: boolean;
  progress: { done: number; total: number } | null;
  localeReady: boolean;
  onAddRoot: () => void;
  onRemoveRoot: (root: string) => void;
  onSetRootMode: (root: string, mode: RootScanMode) => void;
  onIgnoreFolder: (folderPath: string) => void;
  onAddSkippedExe: (folderPath: string, parentFolder: string) => void;
  onRescan: (force?: boolean) => void;
  onFetchMetadata: () => void;
  onRenameFolders: () => void;
  onSetLocalePath: () => void;
  onAddManual: () => void;
  onSetTheme: (theme: string) => void;
  onSetBlur18Plus: (on: boolean) => void;
  onSetBackgroundMode: (mode: "none" | "dynamic" | "static") => void;
  onSetBackgroundBlur: (blur: number) => void;
  onSetBackgroundOpacity: (opacity: number) => void;
  onChooseBackground: () => void;
  discordStatus: DiscordRpcStatus;
  onSetDiscordRpc: (patch: { enabled?: boolean; clientId?: string; hide18Plus?: boolean }) => void;
  onSetAutoDetect: (on: boolean) => void;
  updateStatus: UpdateStatus | null;
  onCheckUpdates: () => void;
  onDownloadUpdate: () => void;
  onInstallUpdate: () => void;
  onSetAutoCheckUpdates: (on: boolean) => void;
  onBackupImported: (state: { settings: Settings; games: Game[] }) => void;
}

const THEMES = [
  { id: "rose", label: "Midnight Rose", bg: "#0e0e14", accent: "#e0567a" },
  { id: "sakura", label: "Sakura Dusk", bg: "#130f18", accent: "#f082ac" },
  { id: "crimson", label: "Blood Crimson", bg: "#110a0c", accent: "#ff3b5c" },
  { id: "sunset", label: "Tokyo Sunset", bg: "#160e14", accent: "#ff7a59" },
  { id: "amber", label: "Warm Amber", bg: "#120f0c", accent: "#e69c45" },
  { id: "matcha", label: "Matcha Cream", bg: "#111510", accent: "#9ccc65" },
  { id: "emerald", label: "Forest Jade", bg: "#0c1310", accent: "#45c486" },
  { id: "ocean", label: "Abyssal Blue", bg: "#0b1019", accent: "#4ea1ff" },
  { id: "nord", label: "Nordic Frost", bg: "#1b2029", accent: "#88c0d0" },
  { id: "cyberpunk", label: "Neon Cyber", bg: "#0b0914", accent: "#00e5ff" },
  { id: "lavender", label: "Twilight Lavender", bg: "#14121d", accent: "#a78bfa" },
  { id: "dracula", label: "Vampire Night", bg: "#161722", accent: "#bd93f9" },
  { id: "oled", label: "Pitch Black", bg: "#000000", accent: "#e0567a" },
  { id: "light", label: "Daylight Paper", bg: "#f4f3f7", accent: "#d43d67" },
  { id: "cream", label: "Warm Paper", bg: "#f5efe6", accent: "#c85a32" },
] as const;

/** Everything that configures the launcher rather than launches a game. */
export function SettingsView(p: Props) {
  const [tab, setTab] = useState<"appearance" | "library" | "system">("appearance");
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const visible = p.games.filter((g) => !g.hidden);
  // Manual entries are identified by their fake path, not by category: the user
  // may have reassigned them.
  const manual = p.games.filter((g) => g.rel.startsWith("Manual/")).length;
  const activeTheme = p.settings.theme ?? "rose";
  const bgMode = p.settings.backgroundMode ?? "none";

  return (
    <div className="settings-view">
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {(
          [
            ["appearance", "Appearance"],
            ["library", "Library"],
            ["system", "System"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`seg-btn ${tab === id ? "active" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "appearance" && (
        <>
          <section className="settings-section">
            <h3>Color theme</h3>
            <p className="settings-hint">Pick a palette for the launcher.</p>

            <div className="theme-grid">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  className={`theme-chip ${activeTheme === t.id ? "active" : ""}`}
                  onClick={() => p.onSetTheme(t.id)}
                >
                  <span
                    className="theme-swatch"
                    style={{ background: `linear-gradient(135deg, ${t.bg} 50%, ${t.accent} 50%)` }}
                  />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <h3>Background</h3>
            <p className="settings-hint">Optional blurred backdrop behind your library.</p>

            <div className="seg-group" role="group" aria-label="Background mode">
              {(
                [
                  ["none", "None"],
                  ["dynamic", "Dynamic (from games)"],
                  ["static", "Static image"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  className={`seg-btn ${bgMode === mode ? "active" : ""}`}
                  onClick={() => p.onSetBackgroundMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>

            {bgMode === "static" && (
              <div className="bg-static-row">
                <button className="btn" onClick={p.onChooseBackground}>
                  {p.settings.backgroundImage ? "Change image…" : "Choose image…"}
                </button>
                {p.settings.backgroundImage ? (
                  <img className="bg-thumb-preview" src={p.settings.backgroundImage} alt="" />
                ) : (
                  <span className="settings-hint">No image selected yet.</span>
                )}
              </div>
            )}

            {bgMode !== "none" && (
              <div className="bg-sliders">
                <label className="bg-slider-row">
                  <span>Blur</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={p.settings.backgroundBlur ?? 5}
                    onChange={(e) => p.onSetBackgroundBlur(Number(e.target.value))}
                  />
                  <code>{p.settings.backgroundBlur ?? 5}px</code>
                </label>
                <label className="bg-slider-row">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={10}
                    max={85}
                    value={p.settings.backgroundOpacity ?? 42}
                    onChange={(e) => p.onSetBackgroundOpacity(Number(e.target.value))}
                  />
                  <code>{p.settings.backgroundOpacity ?? 42}%</code>
                </label>
              </div>
            )}
          </section>

          <section className="settings-section">
            <h3>Content</h3>
            <div className="settings-pill-row">
              <div className="settings-pill-text">
                <span>Blur explicit covers &amp; screenshots</span>
                <small>Uses VNDB cover ratings, or manual 18+ for unmatched games.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(p.settings.blur18Plus)}
                className={`pill-switch${p.settings.blur18Plus ? " active" : ""}`}
                onClick={() => p.onSetBlur18Plus(!p.settings.blur18Plus)}
              >
                <span className="pill-switch-knob" />
              </button>
            </div>
          </section>
        </>
      )}

      {tab === "library" && (
        <>
          <section className="settings-section">
            <h3>Library folders</h3>
            <p className="settings-hint">
              Put your VNs in a folder and add it here. You can put them in subfolders if you want to
              categorize them, or change the scan mode next to each folder.
            </p>

            <div className="settings-list">
              {p.settings.libraryRoots.map((root) => {
                const mode: RootScanMode = p.settings.rootModes?.[root] ?? "auto";
                const offline = p.offlineRoots.includes(root);
                return (
                  <div className={`settings-row ${offline ? "warn" : ""}`} key={root}>
                    <code title={root}>{root}</code>
                    {offline && <span className="root-badge-offline">Offline</span>}
                    <select
                      className="filter-select root-mode-select"
                      value={mode}
                      disabled={p.scanning}
                      title="Folder structure mode for this root"
                      onChange={(e) => p.onSetRootMode(root, e.target.value as RootScanMode)}
                    >
                      <option value="auto">Auto</option>
                      <option value="categorized">Categorized</option>
                      <option value="flat">Flat</option>
                      <option value="recursive">Recursive</option>
                    </select>
                    <button className="btn tiny" onClick={() => p.onRemoveRoot(root)}>
                      Remove
                    </button>
                  </div>
                );
              })}
              {p.settings.libraryRoots.length === 0 && (
                <div className="settings-hint">No folders added yet.</div>
              )}
            </div>

            {p.scanNotice && <p className="settings-hint scan-notice">{p.scanNotice}</p>}

            <div className="settings-actions">
              <button className="btn" onClick={p.onAddRoot}>
                Add folder
              </button>
              <button className="btn" onClick={() => p.onRescan(false)} disabled={p.scanning || p.settings.libraryRoots.length === 0}>
                {p.scanning ? "Scanning…" : "Rescan"}
              </button>
              <button
                className="btn"
                onClick={() => p.onRescan(true)}
                disabled={p.scanning || p.settings.libraryRoots.length === 0}
                title="Walk every folder again ignoring the mtime cache"
              >
                Full rescan
              </button>
            </div>

            {p.skippedFolders.length > 0 && (
              <div className="skipped-box">
                <button className="btn tiny" onClick={() => setShowSkipped((v) => !v)}>
                  {showSkipped ? "Hide" : "Show"} skipped folders ({p.skippedFolders.length})
                </button>
                {showSkipped && (
                  <div className="settings-list skipped-list">
                    {p.skippedFolders.map((s) => (
                      <div className="settings-row" key={s.path}>
                        <div className="skipped-info">
                          <strong>{s.name}</strong>
                          <span className="settings-hint" title={s.path}>
                            {" "}— {s.parentFolder} ({s.reason})
                          </span>
                        </div>
                        <button
                          className="btn tiny"
                          onClick={() => p.onAddSkippedExe(s.path, s.parentFolder)}
                        >
                          Pick exe…
                        </button>
                        <button className="btn tiny" onClick={() => p.onIgnoreFolder(s.path)}>
                          Ignore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="settings-section">
            <h3>Manual entries</h3>
            <p className="settings-hint">
              Add a single executable the scanner cannot find. It appears under <strong>Manual</strong> and survives rescans.
            </p>
            <div className="settings-actions">
              <button className="btn" onClick={p.onAddManual}>
                Add game exe…
              </button>
              <span className="settings-count">{manual} added</span>
            </div>
          </section>

          <section className="settings-section">
            <h3>Metadata</h3>
            <p className="settings-hint">
              Matches games against VNDB and downloads cover art. Only confident matches are applied automatically.
            </p>
            <div className="settings-actions">
              <button className="btn" onClick={p.onFetchMetadata} disabled={p.fetching || visible.length === 0}>
                {p.fetching
                  ? p.progress && p.progress.total > 0
                    ? `Fetching ${p.progress.done}/${p.progress.total}`
                    : "Fetching…"
                  : "Fetch metadata"}
              </button>
              <button className="btn" onClick={p.onRenameFolders} disabled={p.games.length === 0}>
                Rename folders…
              </button>
            </div>
          </section>
        </>
      )}

      {tab === "system" && (
        <>
          <section className="settings-section">
            <h3>Locale Emulator</h3>
            <p className="settings-hint">
              Used by the "Run with Japanese locale" toggle on JP-only games.
            </p>
            <div className={`settings-row ${p.localeReady ? "" : "warn"}`}>
              <span>{p.localeReady ? "Detected and ready" : "Not found"}</span>
              <button className="btn tiny" onClick={p.onSetLocalePath}>
                {p.localeReady ? "Change path" : "Set LEProc.exe"}
              </button>
            </div>
          </section>

          <section className="settings-section">
            <h3>Playtime Tracking</h3>
            <div className="settings-pill-row">
              <div className="settings-pill-text">
                <span>Auto-detect running games</span>
                <small>Tracks playtime and Discord Rich Presence even when a VN is launched outside Erogo.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={p.settings.autoDetectRunningGames !== false}
                className={`pill-switch${p.settings.autoDetectRunningGames !== false ? " active" : ""}`}
                onClick={() => p.onSetAutoDetect(p.settings.autoDetectRunningGames === false)}
              >
                <span className="pill-switch-knob" />
              </button>
            </div>
          </section>

          <section className="settings-section">
            <h3>Discord Rich Presence</h3>
            <p className="settings-hint">
              Shows what visual novel you are playing on Discord with an elapsed timer. Clears automatically when idle.
            </p>
            <div
              className={`settings-row ${
                p.settings.discordRpcEnabled && p.discordStatus.state === "no-client-id" ? "warn" : ""
              }`}
            >
              <span>
                {p.discordStatus.state === "connected"
                  ? p.discordStatus.gameTitle
                    ? `Connected · Playing ${p.discordStatus.gameTitle}`
                    : "Connected to Discord (idle)"
                  : p.discordStatus.state === "disconnected"
                    ? "Waiting for Discord desktop app…"
                    : p.discordStatus.state === "no-client-id"
                      ? "Enter a Client ID below to connect"
                      : "Off"}
              </span>
            </div>

            <div className="settings-pill-row" style={{ marginTop: 10 }}>
              <div className="settings-pill-text">
                <span>Enable Discord Rich Presence</span>
                <small>Only active while a game session is running.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(p.settings.discordRpcEnabled)}
                className={`pill-switch${p.settings.discordRpcEnabled ? " active" : ""}`}
                onClick={() => p.onSetDiscordRpc({ enabled: !p.settings.discordRpcEnabled })}
              >
                <span className="pill-switch-knob" />
              </button>
            </div>

            <div className="settings-pill-row" style={{ marginTop: 8 }}>
              <div className="settings-pill-text">
                <span>Mask 18+ titles</span>
                <small>Shows "Playing a Visual Novel" and hides studio &amp; VNDB button for explicit games.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={p.settings.discordRpcHide18Plus !== false}
                className={`pill-switch${p.settings.discordRpcHide18Plus !== false ? " active" : ""}`}
                onClick={() =>
                  p.onSetDiscordRpc({ hide18Plus: p.settings.discordRpcHide18Plus === false })
                }
              >
                <span className="pill-switch-knob" />
              </button>
            </div>
          </section>

          <section className="settings-section">
            <h3>Backup &amp; Restore</h3>
            <p className="settings-hint">
              Exports or restores your library metadata, playtime, covers, and save backups as a folder.
            </p>
            <div className="settings-actions">
              <button
                className="btn"
                onClick={async () => {
                  const res = await window.launcher.exportBackup();
                  if (!res) return;
                  setBackupMsg(res.ok ? `Exported to ${res.dest}` : res.error ?? "Export failed");
                }}
              >
                Export backup…
              </button>
              <button
                className="btn"
                onClick={async () => {
                  const res = await window.launcher.importBackup();
                  if (!res) return;
                  if (res.ok && res.state) {
                    p.onBackupImported(res.state);
                    setBackupMsg("Backup restored.");
                  } else {
                    setBackupMsg(res.error ?? "Import failed");
                  }
                }}
              >
                Import backup…
              </button>
            </div>
            {backupMsg && <p className="settings-hint">{backupMsg}</p>}
          </section>

          <section className="settings-section">
            <h3>Updates</h3>
            <p className="settings-hint">
              Current version:{" "}
              <strong>
                {p.updateStatus ? `v${p.updateStatus.currentVersion}` : "—"}
                {p.updateStatus?.portable ? " · Portable" : ""}
              </strong>
            </p>
            <div className={`settings-row ${p.updateStatus?.state === "error" ? "warn" : ""}`}>
              <span>
                {!p.updateStatus || p.updateStatus.state === "idle"
                  ? "Ready to check for updates"
                  : p.updateStatus.state === "checking"
                    ? "Checking for updates…"
                    : p.updateStatus.state === "available"
                      ? p.updateStatus.portable
                        ? `v${p.updateStatus.latestVersion} available on GitHub`
                        : `v${p.updateStatus.latestVersion} is available`
                      : p.updateStatus.state === "not-available"
                        ? "You are on the latest version"
                        : p.updateStatus.state === "downloading"
                          ? `Downloading v${p.updateStatus.latestVersion}… ${p.updateStatus.progress ?? 0}%`
                          : p.updateStatus.state === "downloaded"
                            ? `v${p.updateStatus.latestVersion} is ready to install`
                            : p.updateStatus.state === "unsupported"
                              ? p.updateStatus.error ?? "Auto-updates are only available in packaged builds."
                              : p.updateStatus.error ?? "Update check failed."}
              </span>
              {p.updateStatus?.state === "available" && p.updateStatus.portable && p.updateStatus.releaseUrl && (
                <button
                  className="btn tiny primary"
                  onClick={() => void window.launcher.openExternal(p.updateStatus!.releaseUrl!)}
                >
                  Download from GitHub
                </button>
              )}
              {p.updateStatus?.state === "available" && !p.updateStatus.portable && (
                <button className="btn tiny primary" onClick={p.onDownloadUpdate}>
                  Download
                </button>
              )}
              {p.updateStatus?.state === "downloaded" && (
                <button className="btn tiny primary" onClick={p.onInstallUpdate}>
                  Restart &amp; Update
                </button>
              )}
              <button
                className="btn tiny"
                disabled={
                  p.updateStatus?.state === "checking" || p.updateStatus?.state === "downloading"
                }
                onClick={p.onCheckUpdates}
              >
                {p.updateStatus?.state === "checking" ? "Checking…" : "Check for updates"}
              </button>
            </div>
            {p.updateStatus?.state === "downloading" && (
              <div className="update-progress settings-update-progress" aria-label="Download progress">
                <div
                  className="update-progress-bar"
                  style={{ width: `${p.updateStatus.progress ?? 0}%` }}
                />
              </div>
            )}
            <div className="settings-pill-row" style={{ marginTop: 10 }}>
              <div className="settings-pill-text">
                <span>Check for updates on startup</span>
                <small>Checks GitHub Releases in the background a few seconds after launch.</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={p.settings.autoCheckUpdates !== false}
                className={`pill-switch${p.settings.autoCheckUpdates !== false ? " active" : ""}`}
                onClick={() => p.onSetAutoCheckUpdates(p.settings.autoCheckUpdates === false)}
              >
                <span className="pill-switch-knob" />
              </button>
            </div>
          </section>

          <section className="settings-section">
            <h3>About</h3>
            <div className="settings-kv">
              {p.updateStatus && (
                <div>
                  <span>Version</span>
                  <strong>v{p.updateStatus.currentVersion}</strong>
                </div>
              )}
              <div>
                <span>Games</span>
                <strong>{visible.length}</strong>
              </div>
              <div>
                <span>Hidden</span>
                <strong>{p.games.length - visible.length}</strong>
              </div>
              <div>
                <span>With cover</span>
                <strong>{visible.filter((g) => g.cover).length}</strong>
              </div>
              <div>
                <span>On VNDB</span>
                <strong>{visible.filter((g) => g.vndbId).length}</strong>
              </div>
              <div>
                <span>Last scan</span>
                <strong>
                  {p.settings.lastScan ? new Date(p.settings.lastScan).toLocaleDateString() : "—"}
                </strong>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
