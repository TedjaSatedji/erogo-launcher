import { useEffect, useState } from "react";
import type { Game } from "../types";
import { formatPlaytime } from "../types";
import { MetadataSearch } from "./MetadataSearch";
import { VndbInfo } from "./VndbInfo";

interface Props {
  game: Game;
  /** Every category in use, for the datalist suggestions. */
  allCategories: string[];
  playingSince?: number | null;
  onClose: () => void;
  onLaunch: () => void;
  onChanged: () => void;
  /** Applies a fresh game list returned by a category change. */
  applyGames: (games: Game[]) => void;
}

export function DetailPanel({
  game,
  allCategories,
  playingSince,
  onClose,
  onLaunch,
  onChanged,
  applyGames,
}: Props) {
  const [titleDraft, setTitleDraft] = useState(game.title);
  const [notes, setNotes] = useState(game.notes ?? "");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    setTitleDraft(game.title);
    setNotes(game.notes ?? "");
    setSaveMsg(null);
    setRenameError(null);
  }, [game.id, game.title, game.notes]);

  useEffect(() => {
    if (!playingSince) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [playingSince]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "Enter" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        onLaunch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onLaunch]);

  // Rename uses the draft title, so an unsaved title edit still applies.
  const renameFolder = async () => {    setRenameBusy(true);
    setRenameError(null);
    try {
      // Persist the draft first: renameOne reads the stored title server-side.
      if (titleDraft.trim() && titleDraft !== game.title) {
        await window.launcher.setTitle(game.id, titleDraft);
        onChanged();
      }
      const res = await window.launcher.renameOne(game.id);
      if (!res.ok) {
        // Title may have saved even though the rename failed; keep the panel truthful.
        setRenameError(res.error ?? "Rename failed");
        return;
      }
      onChanged();
      // The id is derived from the folder path, so this panel now points at a
      // record that no longer exists. Close it rather than show stale data.
      onClose();
    } finally {
      setRenameBusy(false);
    }
  };

  // Hides only: the folder is untouched, so this needs no confirmation.
  const removeEntry = async () => {
    await window.launcher.hide(game.id);
    onChanged();
    onClose();
  };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="detail">
        <button className="detail-close" onClick={onClose} aria-label="Close">
          ✕
        </button>

        <div className="detail-hero">
          {game.cover && <img className="detail-hero-bg" src={game.cover} alt="" aria-hidden="true" />}
          <div className="detail-hero-scrim" aria-hidden="true" />
          <div className="detail-hero-inner">
            <div className="detail-cover" onClick={() => window.launcher.setCover(game.id).then(onChanged)}>
              {game.cover ? (
                <img src={game.cover} alt="" />
              ) : (
                <div className="cover-placeholder large">
                  <span>{game.title}</span>
                </div>
              )}
              <span className="cover-hint">Change cover</span>
            </div>

            <div className="detail-hero-meta">
              <input
                className="detail-title-input"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => titleDraft.trim() && titleDraft !== game.title && window.launcher.setTitle(game.id, titleDraft).then(onChanged)}
              />

              <div className="detail-cat-inline">
                <span className="detail-cat-value">{game.category}</span>
                {game.categorySource === "custom" && (
                  <span className="detail-cat-custom">custom</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Identity first: the VNDB block sits above the actions. */}
        {game.vndbId ? (
          <VndbInfo gameId={game.id} vndbId={game.vndbId} details={game.vndb} />
        ) : (
          <div className="vndb-unmatched">
            Not matched on VNDB — use the search below.
          </div>
        )}

        <button className="btn primary big" onClick={onLaunch}>
          {playingSince ? `Playing · ${formatSessionTimer(nowMs - playingSince)}` : "▶ Launch"}
        </button>

        <div className="detail-personal">
          <div className="detail-personal-row">
            <label>
              <span>Status</span>
              <select
                className="cat-input"
                value={game.status ?? ""}
                onChange={(e) =>
                  window.launcher.setStatus(game.id, e.target.value || null).then(onChanged)
                }
              >
                <option value="">None</option>
                <option value="playing">Playing</option>
                <option value="completed">Completed</option>
                <option value="on_hold">On Hold</option>
                <option value="dropped">Dropped</option>
              </select>
            </label>
            <label>
              <span>My Score</span>
              <select
                className="cat-input"
                value={game.personalRating ?? ""}
                onChange={(e) =>
                  window.launcher
                    .setRating(game.id, e.target.value ? Number(e.target.value) : null)
                    .then(onChanged)
                }
              >
                <option value="">—</option>
                {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n}/10
                  </option>
                ))}
              </select>
            </label>
          </div>
          <textarea
            className="detail-notes"
            placeholder="Personal notes…"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== (game.notes ?? "")) {
                window.launcher.setNotes(game.id, notes).then(onChanged);
              }
            }}
          />
        </div>

        <div className="detail-actions">
          <button
            className="btn ghost"
            onClick={() => window.launcher.setFavorite(game.id, !game.favorite).then(onChanged)}
          >
            {game.favorite ? "★ Favorited" : "☆ Favorite"}
          </button>
          <button className="btn ghost" onClick={() => window.launcher.openFolder(game.id)}>
            Open folder
          </button>
        </div>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={Boolean(game.useLocale)}
            onChange={(e) => window.launcher.setLocale(game.id, e.target.checked).then(onChanged)}
          />
          <span>
            Run with Japanese locale
            <small>Uses Locale Emulator. Needed by most JP-only engines.</small>
          </span>
        </label>

        {game.lastPlayed && (
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={Boolean(game.hideFromRecent)}
              onChange={(e) =>
                window.launcher.setRecentHidden(game.id, e.target.checked).then(onChanged)
              }
            />
            <span>
              Hide from Continue playing
              <small>Stays in the grid and keeps its play history.</small>
            </span>
          </label>
        )}

        <RouteList game={game} onChanged={onChanged} />

        <div className="detail-file">
          <label>Executable</label>
          <div className="file-row">
            <code title={game.exe}>{shortPath(game.exe)}</code>
            <button
              className="btn tiny"
              onClick={() => window.launcher.pickExe(game.id).then(onChanged)}
            >
              Change
            </button>
          </div>
        </div>

        <div className="detail-file">
          <label>Category</label>
          <div className="file-row">
            <select
              className="cat-input"
              value={game.category}
              onChange={async (e) => {
                const res = await window.launcher.setCategory(game.id, e.target.value);
                applyGames(res.games);
              }}
            >
              {!allCategories.includes(game.category) && (
                <option value={game.category}>{game.category}</option>
              )}
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {game.categorySource === "custom" && (
              <button
                className="btn tiny"
                title={`Use the folder name "${game.parentFolder}"`}
                onClick={async () => {
                  const res = await window.launcher.resetCategory(game.id);
                  applyGames(res.games);
                }}
              >
                ↺
              </button>
            )}
          </div>
          <small className="cat-hint">
            Folder is “{game.parentFolder}”. Changing this only relabels the game.
          </small>
        </div>

        <div className="detail-file">
          <label>Folder</label>
          <div className="file-row">
            <code title={game.folder}>{game.folder}</code>
            <button className="btn tiny" onClick={renameFolder} disabled={renameBusy}>
              {renameBusy ? "…" : "Rename"}
            </button>
          </div>
          {renameError && <small className="rename-error">{renameError}</small>}
        </div>

        <div className="detail-file">
          <label>Save folder</label>
          <div className="file-row">
            <code title={game.savePath ?? ""}>{game.savePath ? shortPath(game.savePath) : "Not linked"}</code>
            <button
              className="btn tiny"
              onClick={() => window.launcher.pickSave(game.id).then(onChanged)}
            >
              {game.savePath ? "Change" : "Link"}
            </button>
            {game.savePath && (
              <>
                <button
                  className="btn tiny"
                  onClick={() => window.launcher.openSave(game.id)}
                  title="Open save folder"
                >
                  Open
                </button>
                <button
                  className="btn tiny"
                  onClick={async () => {
                    const res = await window.launcher.backupSave(game.id);
                    setSaveMsg(res.ok ? "Backup saved!" : res.error ?? "Backup failed");
                    setTimeout(() => setSaveMsg(null), 3500);
                  }}
                  title="Copy save folder into save-backups"
                >
                  Backup
                </button>
              </>
            )}
          </div>
          {saveMsg && <small className="cat-hint">{saveMsg}</small>}
        </div>

        <MetadataSearch gameId={game.id} currentTitle={game.folder} onChanged={onChanged} />

        <div className="detail-stats">
          <div>
            <span>Played</span>
            <strong>{game.playCount ?? 0}×</strong>
          </div>
          <div>
            <span>Playtime</span>
            <strong>{formatPlaytime(game.playtimeSeconds)}</strong>
          </div>
          <div>
            <span>Last played</span>
            <strong>{game.lastPlayed ? relativeTime(game.lastPlayed) : "Never"}</strong>
          </div>
        </div>
        {game.lastPlayed && <small className="stats-sub">{new Date(game.lastPlayed).toLocaleString()}</small>}

        <div className="detail-danger">
          <button className="btn ghost" onClick={removeEntry}>
            Remove entry
          </button>
          <small>Hides it from the launcher. The folder on disk is not deleted.</small>
        </div>
      </aside>
    </>
  );
}

function shortPath(p: string): string {
  const parts = p.split(/[\\/]/);
  if (parts.length <= 3) return p;
  return "…\\" + parts.slice(-2).join("\\");
}

function formatSessionTimer(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** "3 days ago", "just now" — friendlier than a raw timestamp. */
export function relativeTime(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  return `${Math.floor(months / 12)} year${Math.floor(months / 12) === 1 ? "" : "s"} ago`;
}


/**
 * Route checklist. Fully manual: VNDB's guess only ever appends names, so a
 * ticked route is never lost or reset. Writes the whole list on every change.
 */
function RouteList({ game, onChanged }: { game: Game; onChanged: () => void }) {
  const routes = game.routes ?? [];
  const [draft, setDraft] = useState("");
  const [guess, setGuess] = useState<"idle" | "busy" | "none">("idle");
  const done = routes.filter((r) => r.done).length;

  const save = (next: { name: string; done: boolean }[]) =>
    window.launcher.setRoutes(game.id, next).then(onChanged);

  const add = () => {
    const name = draft.trim();
    if (!name) return;
    if (routes.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      setDraft("");
      return;
    }
    void save([...routes, { name, done: false }]);
    setDraft("");
  };

  const guessRoutes = async () => {
    setGuess("busy");
    const res = await window.launcher.guessRoutes(game.id);
    setGuess(res.found === 0 ? "none" : "idle");
    onChanged();
  };

  return (
    <div className="route-list">
      <div className="route-head">
        <span>Routes</span>
        {routes.length > 0 && (
          <small>
            {done}/{routes.length} done
          </small>
        )}
      </div>

      {routes.map((r, i) => (
        <label className="route-row" key={`${r.name}-${i}`}>
          <input
            type="checkbox"
            checked={r.done}
            onChange={(e) =>
              void save(routes.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))
            }
          />
          <span className={r.done ? "route-name done" : "route-name"}>{r.name}</span>
          <button
            className="route-del"
            title="Remove route"
            onClick={() => void save(routes.filter((_, j) => j !== i))}
          >
            {"\u00d7"}
          </button>
        </label>
      ))}

      <div className="route-add">
        <input
          value={draft}
          placeholder={"Add a route\u2026"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <button className="btn tiny" onClick={add} disabled={!draft.trim()}>
          +
        </button>
      </div>

      {game.vndbId && (
        <button className="btn tiny route-guess" onClick={guessRoutes} disabled={guess === "busy"}>
          {guess === "busy" ? "Looking\u2026" : "Guess from VNDB"}
        </button>
      )}
      {guess === "none" && (
        <small className="route-note">VNDB had no route names for this one.</small>
      )}
    </div>
  );
}