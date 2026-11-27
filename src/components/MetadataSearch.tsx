import { useState } from "react";
import type { VndbMatch } from "../types";

interface Props {
  gameId: string;
  currentTitle: string;
  onChanged: () => void;
}

/**
 * Single-game metadata controls: one-shot auto match, and a manual VNDB search
 * for the folders that auto-matching can never get (scene names, romaji titles).
 */
export function MetadataSearch({ gameId, currentTitle, onChanged }: Props) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<VndbMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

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

      {results === null && !note && (
        <div className="meta-hint">
          Folder reads “{currentTitle}”. Search by the official title if it fails.
        </div>
      )}
    </div>
  );
}
