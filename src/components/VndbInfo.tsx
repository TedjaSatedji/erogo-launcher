import { useEffect, useState } from "react";
import type { VndbDetails } from "../types";

interface Props {
  gameId: string;
  vndbId: string;
  details: VndbDetails | null | undefined;
}

/** Read-only VNDB facts; backfills its own details when the cache is empty. */
export function VndbInfo({ gameId, vndbId, details: initial }: Props) {
  const [details, setDetails] = useState<VndbDetails | null | undefined>(initial);
  const [loading, setLoading] = useState(false);
  const url = `https://vndb.org/${vndbId}`;

  useEffect(() => {
    setDetails(initial);
    // Games matched before details were cached (or by an older build) have none.
    if (initial || loading) return;
    let cancelled = false;
    setLoading(true);
    window.launcher
      .fetchDetails(gameId)
      .then((res) => {
        if (!cancelled) setDetails(res.game?.vndb ?? null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, initial]);

  return (
    <div className="vndb-block">
      <label>VNDB</label>

      {details ? (
        <>
          <div className="vndb-title">{details.title}</div>
          {details.alttitle && <div className="vndb-alt">{details.alttitle}</div>}

          <div className="vndb-facts">
            {details.developer && (
              <div>
                <span>Developer</span>
                <strong>{details.developer}</strong>
              </div>
            )}
            {details.released && (
              <div>
                <span>Released</span>
                <strong>{details.released}</strong>
              </div>
            )}
            {details.rating != null && (
              <div>
                <span>Rating</span>
                <strong>
                  {/* VNDB rates 0-100; users think in /10. */}
                  {(details.rating / 10).toFixed(1)}/10
                  {details.votecount ? <small> ({details.votecount})</small> : null}
                </strong>
              </div>
            )}
            {details.lengthMinutes != null && (
              <div>
                <span>Length</span>
                <strong>{formatLength(details.lengthMinutes)}</strong>
              </div>
            )}
          </div>

          {details.tags.length > 0 && (
            <div className="vndb-tags">
              {details.tags.map((t) => (
                <span className="tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
          )}

          {details.description && <p className="vndb-desc">{details.description}</p>}
        </>
      ) : (
        <div className="meta-hint">
          {loading ? "Loading details from VNDB…" : "No details available for this entry."}
        </div>
      )}

      <button className="btn ghost" onClick={() => window.launcher.openExternal(url)}>
        Open on VNDB ↗
      </button>
    </div>
  );
}

/** "40h", "2h 30m" — VNDB reports total minutes. */
function formatLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0 || h >= 10) return `${h}h`;
  return `${h}h ${m}m`;
}
