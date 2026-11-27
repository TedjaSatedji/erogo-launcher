import { useState } from "react";
import type { MetadataResult, VndbMatch } from "../types";

interface Props {
  results: MetadataResult[];
  onApply: (id: string, match: VndbMatch) => Promise<void>;
  onClose: () => void;
}

/**
 * Weak matches are shown here instead of being applied, because VNDB search
 * happily returns a plausible-looking wrong game ("Rance 10" -> "Sengoku Rance").
 */
export function MetadataReview({ results, onApply, onClose }: Props) {
  // A found match is worth looking at before a blank one, and within each group
  // alphabetical beats discovery order for scanning. Best score first.
  const weak = results
    .filter((r) => !r.matched || r.matched.score < 0.75)
    .sort((a, b) => {
      if (a.matched && !b.matched) return -1;
      if (!a.matched && b.matched) return 1;
      if (a.matched && b.matched && a.matched.score !== b.matched.score) {
        return b.matched.score - a.matched.score;
      }
      return a.title.localeCompare(b.title, "en", { sensitivity: "base" });
    });
  const [applied, setApplied] = useState<Record<string, boolean>>({});

  if (weak.length === 0) {
    return (
      <>
        <div className="scrim" onClick={onClose} />
        <aside className="detail">
          <button className="detail-close" onClick={onClose} aria-label="Close">✕</button>
          <h2 className="review-title">All matches applied</h2>
          <p className="review-note">
            Every game found a confident match. Nothing needs your review.
          </p>
        </aside>
      </>
    );
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="detail" style={{ width: 460 }}>
        <button className="detail-close" onClick={onClose} aria-label="Close">✕</button>
        <h2 className="review-title">Review matches</h2>
        <p className="review-note">
          Confident matches were already applied. These {weak.length} look uncertain — apply only the ones that are right.
        </p>

        <div className="review-list">
          {weak.map((r) => (
            <div className="review-item" key={r.id}>
              <div className="review-current">
                <span className="review-label">Your folder</span>
                <strong>{r.title}</strong>
              </div>
              {r.matched ? (
                <>
                  <div className="review-match">
                    {r.matched.coverUrl && <img src={r.matched.coverUrl} alt="" loading="lazy" />}
                    <div>
                      <span className="review-label">
                        VNDB · {Math.round(r.matched.score * 100)}% match
                      </span>
                      <strong>{r.matched.title}</strong>
                      {r.matched.alttitle && <small>{r.matched.alttitle}</small>}
                    </div>
                  </div>
                  <button
                    className="btn tiny"
                    disabled={applied[r.id]}
                    onClick={async () => {
                      await onApply(r.id, r.matched!);
                      setApplied((p) => ({ ...p, [r.id]: true }));
                    }}
                  >
                    {applied[r.id] ? "Applied" : "Use this cover"}
                  </button>
                </>
              ) : (
                <small className="review-none">No VNDB match found</small>
              )}
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}
