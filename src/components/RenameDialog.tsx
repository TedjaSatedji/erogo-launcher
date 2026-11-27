import { useEffect, useState } from "react";
import type { RenamePlan } from "../types";

interface Props {
  onClose: () => void;
  onApplied: (games: unknown) => void;
}

/**
 * Renames folders to their official titles. Deliberately separate from metadata:
 * renaming is destructive and the user must opt in per folder.
 */
export function RenameDialog({ onClose, onApplied }: Props) {
  const [plans, setPlans] = useState<RenamePlan[] | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    window.launcher.renamePreview().then((p) => {
      setPlans(p);
      // Refused renames start unchecked; usable ones start checked.
      const init: Record<string, boolean> = {};
      for (const plan of p) init[plan.gameId] = !plan.reason;
      setChecked(init);
    });
  }, []);

  const selected = (plans ?? []).filter((p) => checked[p.gameId] && !p.reason);

  const apply = async () => {
    setBusy(true);
    try {
      const res = await window.launcher.renameApply(selected.map((p) => p.gameId));
      onApplied(res.games);
      const failText = res.failures.length ? ` ${res.failures.length} failed.` : "";
      setResult(`Renamed ${res.renamed} folder${res.renamed === 1 ? "" : "s"}.${failText}`);
      setPlans(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="detail" style={{ width: 520 }}>
        <button className="detail-close" onClick={onClose} aria-label="Close">✕</button>
        <h2 className="review-title">Rename folders</h2>
        <p className="review-note">
          Renames the game folder on disk to its official title. Only games with a confirmed VNDB entry are listed.
          Your covers and settings are kept.
        </p>

        <div className="banner" style={{ borderRadius: 8, border: "1px solid #6b4a1a" }}>
          This changes real folder names. Games are briefly unavailable if any file is locked.
        </div>

        {result && <div className="meta-note">{result}</div>}

        {!plans ? (
          result ? null : <div className="meta-note">Loading…</div>
        ) : plans.length === 0 ? (
          <div className="meta-note">Nothing to rename. Fetch metadata first, or folders already match their titles.</div>
        ) : (
          <>
            <div className="review-list">
              {plans.map((p) => (
                <label className={`rename-item ${p.reason ? "blocked" : ""}`} key={p.gameId}>
                  <input
                    type="checkbox"
                    checked={Boolean(checked[p.gameId])}
                    disabled={Boolean(p.reason)}
                    onChange={(e) => setChecked((c) => ({ ...c, [p.gameId]: e.target.checked }))}
                  />
                  <span className="rename-body">
                    <small className="rename-from">{p.currentFolder}</small>
                    <span className="rename-arrow">→</span>
                    <strong>{p.proposedFolder || "—"}</strong>
                    {p.reason && <small className="rename-reason">{p.reason}</small>}
                  </span>
                </label>
              ))}
            </div>
            <button className="btn primary" onClick={apply} disabled={busy || selected.length === 0}>
              {busy ? "Renaming…" : `Rename ${selected.length} folder${selected.length === 1 ? "" : "s"}`}
            </button>
          </>
        )}
      </aside>
    </>
  );
}
