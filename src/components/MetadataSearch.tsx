import { useEffect, useState } from "react";
import type { VndbDetails, VndbMatch } from "../types";

interface Props {
  gameId: string;
  currentTitle: string;
  details?: VndbDetails | null;
  hasVndbId?: boolean;
  onChanged: () => void;
}

/**
 * Single-game metadata controls: one-shot auto match, manual VNDB search,
 * and manual metadata editing for games without a VNDB entry.
 */
export function MetadataSearch({ gameId, currentTitle, details, hasVndbId, onChanged }: Props) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<VndbMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [editingManual, setEditingManual] = useState(false);
  const [developer, setDeveloper] = useState("");
  const [released, setReleased] = useState("");
  const [alttitle, setAlttitle] = useState("");
  const [lengthHours, setLengthHours] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    setEditingManual(false);
    setResults(null);
    setNote(null);
  }, [gameId]);

  const openManualEditor = () => {
    setDeveloper(details?.developer ?? "");
    setReleased(details?.released ?? "");
    setAlttitle(details?.alttitle ?? "");
    setLengthHours(
      details?.lengthMinutes ? String(Math.round((details.lengthMinutes / 60) * 10) / 10) : "",
    );
    setTagsText((details?.tags ?? []).join(", "));
    setDescription(details?.description ?? "");
    setEditingManual(true);
  };

  const saveManual = async () => {
    setBusy(true);
    try {
      const hours = Number(lengthHours);
      const lengthMinutes =
        lengthHours.trim() && Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null;
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await window.launcher.setMetadata(gameId, {
        developer: developer.trim() || null,
        released: released.trim() || null,
        alttitle: alttitle.trim() || null,
        lengthMinutes,
        tags,
        description: description.trim() || null,
      });
      setEditingManual(false);
      setNote("Metadata saved.");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const clearManual = async () => {
    setBusy(true);
    try {
      await window.launcher.setMetadata(gameId, null);
      setEditingManual(false);
      setNote("Custom metadata cleared.");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const autoFetch = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await window.launcher.fetchOne(gameId);
      if (!res.match) setNote("No match found. Try a manual search.");
      else if (res.match.score >= 0.75) {
        setNote(`Applied: ${res.match.title}`);
        onChanged();
      } else {
        setNote(`Weak match (${Math.round(res.match.score * 100)}%). Confirm below.`);
        setResults([res.match]);
      }
    } finally {
      setBusy(false);
    }
  };

  const search = async () => {
    if (term.trim().length < 2) return;
    setBusy(true);
    setNote(null);
    try {
      const found = await window.launcher.searchVndb(term);
      setResults(found);
      if (found.length === 0) setNote("Nothing on VNDB for that term.");
    } finally {
      setBusy(false);
    }
  };

  const apply = async (m: VndbMatch) => {
    await window.launcher.applyMetadata(gameId, m, m.title);
    setResults(null);
    setNote(`Applied: ${m.title}`);
    onChanged();
  };

  return (
    <div className="meta-block">
      <label>Metadata</label>

      <button className="btn ghost" onClick={autoFetch} disabled={busy}>
        {busy ? "Working…" : "Fetch for this game"}
      </button>

      <div className="meta-search-row">
        <input
          className="search meta-input"
          placeholder="Search VNDB manually…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
        />
        <button className="btn tiny" onClick={search} disabled={busy || term.trim().length < 2}>
          Go
        </button>
      </div>

      {note && <div className="meta-note">{note}</div>}

      {results && results.length > 0 && (
        <div className="meta-results">
          {results.map((m) => (
            <button className="meta-result" key={m.id} onClick={() => apply(m)}>
              {m.coverUrl ? (
                <img src={m.coverUrl} alt="" loading="lazy" />
              ) : (
                <div className="meta-result-noart">{m.title.charAt(0)}</div>
              )}
              <span>
                <strong>{m.title}</strong>
                {m.alttitle && <small>{m.alttitle}</small>}
                {(m.developer || m.released) && (
                  <small>{[m.developer, m.released].filter(Boolean).join(" · ")}</small>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      {results === null && !note && !editingManual && (
        <div className="meta-hint">
          Folder reads “{currentTitle}”. Search by the official title if it fails.
        </div>
      )}

      {!editingManual ? (
        <button
          type="button"
          className="btn ghost"
          onClick={openManualEditor}
          disabled={busy}
        >
          {details ? "Edit metadata manually" : "Add metadata manually"}
        </button>
      ) : (
        <div className="meta-manual-form">
          <div className="detail-personal-row">
            <label>
              <span>Developer</span>
              <input
                type="text"
                className="cat-input"
                placeholder="Studio name"
                value={developer}
                onChange={(e) => setDeveloper(e.target.value)}
              />
            </label>
            <label>
              <span>Release date</span>
              <input
                type="text"
                className="cat-input"
                placeholder="YYYY-MM-DD"
                value={released}
                onChange={(e) => setReleased(e.target.value)}
              />
            </label>
          </div>
          <div className="detail-personal-row">
            <label>
              <span>Original title</span>
              <input
                type="text"
                className="cat-input"
                placeholder="Alt / JP title"
                value={alttitle}
                onChange={(e) => setAlttitle(e.target.value)}
              />
            </label>
            <label>
              <span>Est. hours</span>
              <input
                type="number"
                min={0}
                step={0.5}
                className="cat-input"
                placeholder="e.g. 25"
                value={lengthHours}
                onChange={(e) => setLengthHours(e.target.value)}
              />
            </label>
          </div>
          <div className="detail-file">
            <label>Tags</label>
            <input
              type="text"
              className="cat-input"
              placeholder="Romance, Comedy, Mystery…"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </div>
          <div className="detail-file">
            <label>Description</label>
            <textarea
              className="detail-notes"
              rows={3}
              placeholder="Synopsis…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="meta-manual-actions">
            <button type="button" className="btn tiny" onClick={() => void saveManual()} disabled={busy}>
              Save
            </button>
            {!hasVndbId && details && (
              <button
                type="button"
                className="btn tiny ghost"
                onClick={() => void clearManual()}
                disabled={busy}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="btn tiny ghost"
              onClick={() => setEditingManual(false)}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
