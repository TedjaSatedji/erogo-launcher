import { useEffect, useRef, useState } from "react";
import type { Game } from "../types";
import { AGE_RATING_LABELS, formatAgeRating, formatPlaytime, isCoverBlurred, type AgeRating } from "../types";
import { formatSessionTimer, relativeTime, shortPath } from "../lib/format";
import { MetadataSearch } from "./MetadataSearch";
import { RouteList } from "./RouteList";
import { VndbInfo } from "./VndbInfo";

interface Props {
  game: Game;
  games: Game[];
  /** Every category in use, for the datalist suggestions. */
  allCategories: string[];
  playingSince?: number | null;
  blur18Plus?: boolean;
  onClose: () => void;
  onSelectGame: (game: Game) => void;
  onLaunch: () => void;
  onStop: () => void;
  onChanged: () => void;
  /** Applies a fresh game list returned by a category change. */
  applyGames: (games: Game[]) => void;
}

export function DetailPanel({
  game,
  games,
  allCategories,
  playingSince,
  blur18Plus,
  onClose,
  onSelectGame,
  onLaunch,
  onStop,
  onChanged,
  applyGames,
}: Props) {
  const blurred = isCoverBlurred(game, blur18Plus);
  const [titleDraft, setTitleDraft] = useState(game.title);
  const [notes, setNotes] = useState(game.notes ?? "");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const formatEditablePlaytime = (seconds: number | null | undefined) => {
    if (!seconds || seconds <= 0) return "0m";
    const totalMinutes = Math.floor(seconds / 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  };

  const parsePlaytimeDraft = (raw: string): number | null => {
    const s = raw.trim().toLowerCase();
    if (!s) return null;
    const hm = /^(\d+(?:\.\d+)?)\s*h(?:\s*(\d+(?:\.\d+)?)\s*m)?$/.exec(s);
    if (hm) return Math.max(0, Math.round(Number(hm[1]) * 3600 + (hm[2] ? Number(hm[2]) * 60 : 0)));
    const mins = /^(\d+(?:\.\d+)?)\s*m$/.exec(s);
    if (mins) return Math.max(0, Math.round(Number(mins[1]) * 60));
    const colon = /^(\d+):(\d{1,2})$/.exec(s);
    if (colon && Number(colon[2]) < 60) return Math.max(0, Number(colon[1]) * 3600 + Number(colon[2]) * 60);
    const plain = /^(\d+(?:\.\d+)?)$/.exec(s);
    if (plain) return Math.max(0, Math.round(Number(plain[1]) * 3600));
    return null;
  };

  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [playtimeDraft, setPlaytimeDraft] = useState(() => formatEditablePlaytime(game.playtimeSeconds));
  const [tab, setTab] = useState<"overview" | "progress" | "manage">("overview");
  const detailRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = detailRef.current;
    if (!el || el.scrollTop === 0) return;
    const start = el.scrollTop;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 140);
      el.scrollTop = start * (1 - p) ** 3;
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [game.id]);

  useEffect(() => {
    setTitleDraft(game.title);
    setNotes(game.notes ?? "");
    setSaveMsg(null);
    setRenameError(null);
  }, [game.id, game.title, game.notes]);

  useEffect(() => {
    setPlaytimeDraft(formatEditablePlaytime(game.playtimeSeconds));
  }, [game.id, game.playtimeSeconds]);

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
      if (e.key === "Enter" && !playingSince && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        onLaunch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onLaunch, playingSince]);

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

  const savePlaytime = async () => {
    if (playingSince) return;
    const baseline = formatEditablePlaytime(game.playtimeSeconds);
    if (playtimeDraft.trim() === baseline) {
      setPlaytimeDraft(baseline);
      return;
    }
    const parsed = parsePlaytimeDraft(playtimeDraft);
    if (parsed === null) {
      setPlaytimeDraft(baseline);
      return;
    }
    await window.launcher.setPlaytime(game.id, parsed);
    onChanged();
  };

  const infoBlock = (
    <>
      {game.vndbId || game.vndb ? (
        <VndbInfo
          gameId={game.id}
          vndbId={game.vndbId}
          details={game.vndb}
          games={games}
          blur18Plus={blur18Plus}
          onSelectGame={onSelectGame}
        />
      ) : (
        <div className="vndb-unmatched">
          <span>Not matched on VNDB — search or add details in Manage.</span>
          <button type="button" className="btn tiny" onClick={() => setTab("manage")}>
            Add
          </button>
        </div>
      )}

      <div className="detail-stats">
        <div>
          <span>Played</span>
          <strong>{game.playCount ?? 0}×</strong>
        </div>
        <button
          type="button"
          className="detail-stat-btn"
          onClick={() => setTab("progress")}
          title="Edit playtime in Progress"
        >
          <span>Playtime</span>
          <strong>{formatPlaytime(game.playtimeSeconds)}</strong>
        </button>
        <div>
          <span>Last played</span>
          <strong>{game.lastPlayed ? relativeTime(game.lastPlayed) : "Never"}</strong>
        </div>
      </div>
      {game.lastPlayed && <small className="stats-sub">{new Date(game.lastPlayed).toLocaleString()}</small>}
    </>
  );

  const progressBlock = (
    <>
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
        <div className="detail-file">
          <label>Playtime</label>
          <input
            type="text"
            className="cat-input playtime-input"
            placeholder="e.g. 12h 30m, 12:30, 90m"
            aria-label="Playtime"
            disabled={Boolean(playingSince)}
            value={playtimeDraft}
            onChange={(e) => setPlaytimeDraft(e.target.value)}
            onBlur={() => void savePlaytime()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void savePlaytime();
                e.currentTarget.blur();
              }
            }}
          />
          {playingSince && <small className="cat-hint">Tracking live session…</small>}
        </div>
        <div className="detail-file">
          <label>Notes</label>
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
      </div>

      <RouteList game={game} onChanged={onChanged} />
    </>
  );

  const manageBlock = (
    <div className="detail-manage">
      <div className="detail-file">
        <label>Age Rating</label>
        <select
          className="cat-input"
          value={game.ageRating ?? ""}
          onChange={(e) =>
            window.launcher
              .setAgeRating(game.id, e.target.value || null)
              .then(onChanged)
          }
        >
          <option value="">
            {game.vndb?.ageRating
              ? `Auto (${formatAgeRating(game.vndb.ageRating)})`
              : "None"}
          </option>
          {(Object.keys(AGE_RATING_LABELS) as AgeRating[]).map((key) => (
            <option key={key} value={key}>
              {AGE_RATING_LABELS[key]}
            </option>
          ))}
        </select>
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

      <MetadataSearch
        gameId={game.id}
        currentTitle={game.folder}
        details={game.vndb}
        hasVndbId={Boolean(game.vndbId)}
        onChanged={onChanged}
      />

      <div className="detail-danger">
        <button className="btn ghost" onClick={removeEntry}>
          Remove entry
        </button>
        <small>Hides it from the launcher. The folder on disk is not deleted.</small>
      </div>
    </div>
  );

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="detail" ref={detailRef}>
        <button className="detail-close" onClick={onClose} aria-label="Close">
          ✕
        </button>

        <div className="detail-hero">
          {game.cover && (
            <img
              className={`detail-hero-bg${blurred ? " cover-blurred" : ""}`}
              src={game.cover}
              alt=""
              aria-hidden="true"
            />
          )}
          <div className="detail-hero-scrim" aria-hidden="true" />
          <div className="detail-hero-inner">
            <div className="detail-cover" onClick={() => window.launcher.setCover(game.id).then(onChanged)}>
              {game.cover ? (
                <img className={blurred ? "cover-blurred" : undefined} src={game.cover} alt="" />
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

        {playingSince ? (
          <button className="btn danger big" onClick={onStop} title="Stop running game">
            ■ Stop · {formatSessionTimer(nowMs - playingSince)}
          </button>
        ) : (
          <button className="btn primary big" onClick={onLaunch}>
            ▶ Launch
          </button>
        )}

        <div className="detail-actions">
          <button
            className="btn ghost"
            onClick={() => window.launcher.setFavorite(game.id, !game.favorite).then(onChanged)}
          >
            {game.favorite ? "★ Favorited" : "☆ Favorite"}
          </button>
          <button className="btn ghost" onClick={() => window.launcher.openFolder(game.id)}>
            Folder
          </button>
          {game.vndbId && (
            <button
              className="btn ghost"
              onClick={() => window.launcher.openExternal(`https://vndb.org/${game.vndbId}`)}
            >
              VNDB ↗
            </button>
          )}
        </div>

        <div className="detail-tabs">
          <button
            className={`seg-btn ${tab === "overview" ? "active" : ""}`}
            onClick={() => setTab("overview")}
          >
            Overview
          </button>
          <button
            className={`seg-btn ${tab === "progress" ? "active" : ""}`}
            onClick={() => setTab("progress")}
          >
            Progress
          </button>
          <button
            className={`seg-btn ${tab === "manage" ? "active" : ""}`}
            onClick={() => setTab("manage")}
          >
            Manage
          </button>
        </div>
        {tab === "overview" && infoBlock}
        {tab === "progress" && progressBlock}
        {tab === "manage" && manageBlock}
      </aside>
    </>
  );
}