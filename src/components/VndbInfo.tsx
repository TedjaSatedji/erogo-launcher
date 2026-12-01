import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EXPLICIT_SEXUAL_THRESHOLD, formatAgeRating, type Game, type VndbDetails } from "../types";

const RELATION_LABELS: Record<string, string> = {
  seq: "Sequel",
  preq: "Prequel",
  fan: "Fandisc",
  orig: "Original",
  side: "Side story",
  par: "Parent story",
  alt: "Alternative",
  set: "Same setting",
  char: "Characters",
  ser: "Series",
};

interface Props {
  gameId: string;
  vndbId?: string | null;
  details: VndbDetails | null | undefined;
  games: Game[];
  blur18Plus?: boolean;
  onSelectGame: (game: Game) => void;
}

/** Read-only VNDB facts; backfills its own details when the cache is empty. */
export function VndbInfo({ gameId, vndbId, details: initial, games, blur18Plus, onSelectGame }: Props) {
  const [details, setDetails] = useState<VndbDetails | null | undefined>(initial);
  const [loading, setLoading] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [fullLoaded, setFullLoaded] = useState(false);
  const shotsRef = useRef<HTMLDivElement | null>(null);
  const shots = details?.screenshots ?? [];

  useEffect(() => {
    setFullLoaded(false);
    if (lightboxIdx === null || shots.length <= 1) return;
    // Preload neighbors so stepping next/prev is usually instant at full res.
    for (const offset of [1, -1]) {
      const next = shots[(lightboxIdx + offset + shots.length) % shots.length];
      if (next) {
        const img = new Image();
        img.src = next.url;
      }
    }
  }, [lightboxIdx, shots]);

  useEffect(() => {
    const el = shotsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [shots.length]);

  useEffect(() => {
    setLightboxIdx(null);
    if (shotsRef.current) shotsRef.current.scrollLeft = 0;
  }, [gameId]);

  useEffect(() => {
    if (lightboxIdx === null || shots.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setLightboxIdx(null);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setLightboxIdx((i) => (i == null ? null : (i - 1 + shots.length) % shots.length));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setLightboxIdx((i) => (i == null ? null : (i + 1) % shots.length));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightboxIdx, shots.length]);

  useEffect(() => {
    setDetails(initial);
    // Games matched before details were cached (or by an older build) have none.
    if (!vndbId || initial || loading) return;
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
  }, [gameId, vndbId, initial]);

  return (
    <div className="vndb-block">
      <div className="vndb-header">
        <label>{vndbId ? "VNDB" : "Details"}</label>
        {details?.ageRating && (
          <span className="vndb-age-badge">{formatAgeRating(details.ageRating)}</span>
        )}
      </div>

      {details ? (
        <>
          {vndbId && <div className="vndb-title">{details.title}</div>}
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

          {shots.length > 0 && (
            <div className="vndb-shots-block">
              <span className="vndb-relations-label">Screenshots</span>
              <div className="vndb-shots" ref={shotsRef}>
                {shots.map((shot, i) => {
                  const blurred = Boolean(blur18Plus && shot.sexual >= EXPLICIT_SEXUAL_THRESHOLD);
                  return (
                    <button
                      key={shot.url}
                      className="vndb-shot-thumb"
                      onClick={() => setLightboxIdx(i)}
                      title={`View screenshot ${i + 1} of ${shots.length}`}
                    >
                      <img
                        className={blurred ? "cover-blurred" : undefined}
                        src={shot.thumbnail}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {details.relations && details.relations.length > 0 && (
            <div className="vndb-relations">
              <span className="vndb-relations-label">Related</span>
              <div className="vndb-relations-list">
                {details.relations.map((rel) => {
                  const owned = games.find((g) => !g.hidden && g.vndbId === rel.id);
                  const kind = RELATION_LABELS[rel.relation] ?? rel.relation;
                  return (
                    <button
                      key={rel.id}
                      className={`vndb-rel-item${owned ? " owned" : ""}`}
                      onClick={() =>
                        owned
                          ? onSelectGame(owned)
                          : window.launcher.openExternal(`https://vndb.org/${rel.id}`)
                      }
                      title={
                        owned
                          ? `Open ${owned.title} in library`
                          : `Open ${rel.title} on VNDB`
                      }
                    >
                      <span className="vndb-rel-kind">{kind}</span>
                      <span className="vndb-rel-title">{owned ? owned.title : rel.title}</span>
                      <span className="vndb-rel-arrow">{owned ? "In library" : "↗"}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="meta-hint">
          {loading ? "Loading details from VNDB…" : "No details available for this entry."}
        </div>
      )}

      {lightboxIdx !== null &&
        shots[lightboxIdx] &&
        createPortal(
          <div className="lightbox-scrim" onClick={() => setLightboxIdx(null)}>
            <button
              className="lightbox-close"
              onClick={() => setLightboxIdx(null)}
              aria-label="Close preview"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
              </svg>
            </button>
            {shots.length > 1 && (
              <button
                className="lightbox-nav prev"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx - 1 + shots.length) % shots.length);
                }}
                aria-label="Previous screenshot"
              >
                <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 3.5L5.5 8 10 12.5" />
                </svg>
              </button>
            )}
            <div className="lightbox-frame" onClick={(e) => e.stopPropagation()}>
              {(() => {
                const shot = shots[lightboxIdx];
                return (
                  <div className="lightbox-img-wrap">
                    <img
                      className={`lightbox-thumb${fullLoaded ? " hidden" : ""}`}
                      src={shot.thumbnail}
                      alt=""
                    />
                    <img
                      key={shot.url}
                      className={`lightbox-full${fullLoaded ? " loaded" : ""}`}
                      src={shot.url}
                      alt=""
                      onLoad={() => setFullLoaded(true)}
                    />
                  </div>
                );
              })()}
              <span className="lightbox-count">
                {lightboxIdx + 1} / {shots.length}
              </span>
            </div>
            {shots.length > 1 && (
              <button
                className="lightbox-nav next"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx + 1) % shots.length);
                }}
                aria-label="Next screenshot"
              >
                <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 3.5L10.5 8 6 12.5" />
                </svg>
              </button>
            )}
          </div>,
          document.body,
        )}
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
