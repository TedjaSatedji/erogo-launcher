interface Props {
  bgCurr: string | null;
  bgPrev: string | null;
  blur: number;
  opacity: number;
  onFadeDone: () => void;
}

/** Blurred dynamic or static background layer with cross-fade between images. */
export function AppBackground({ bgCurr, bgPrev, blur, opacity, onFadeDone }: Props) {
  if (!bgCurr && !bgPrev) return null;

  return (
    <div className="app-bg" aria-hidden="true">
      <div
        className="app-bg-layer"
        style={{ filter: `blur(${blur}px) saturate(1.15)`, opacity }}
      >
        {bgPrev && <img className="app-bg-img app-bg-fade-out" src={bgPrev} alt="" />}
        {bgCurr && (
          <img
            key={bgCurr}
            className="app-bg-img app-bg-fade-in"
            src={bgCurr}
            alt=""
            onAnimationEnd={onFadeDone}
          />
        )}
      </div>
      <div className="app-bg-scrim" />
    </div>
  );
}
