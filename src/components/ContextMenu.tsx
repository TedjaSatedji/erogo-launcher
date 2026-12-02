import { useEffect } from "react";
import type { Game } from "../types";

export interface ContextMenuState {
  game: Game;
  x: number;
  y: number;
}

interface Props {
  menu: ContextMenuState;
  playing?: boolean;
  onClose: () => void;
  onLaunch: (game: Game) => void;
  onStop?: (game: Game) => void;
  onRefresh: () => Promise<void>;
}

export function ContextMenu({ menu, playing, onClose, onLaunch, onStop, onRefresh }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("click", onClose);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("click", onClose);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  const g = menu.game;

  return (
    <div
      className="ctx-menu"
      style={{
        left: Math.min(menu.x, window.innerWidth - 210),
        top: Math.min(menu.y, window.innerHeight - 240),
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {playing && onStop ? (
        <button
          className="ctx-item danger"
          onClick={() => {
            onClose();
            onStop(g);
          }}
        >
          ■ Stop
        </button>
      ) : (
        <button
          className="ctx-item primary"
          onClick={() => {
            onClose();
            onLaunch(g);
          }}
        >
          ▶ Play
        </button>
      )}
      <button
        className="ctx-item"
        onClick={async () => {
          onClose();
          await window.launcher.setFavorite(g.id, !g.favorite);
          await onRefresh();
        }}
      >
        {g.favorite ? "★ Unfavorite" : "☆ Favorite"}
      </button>
      <div className="ctx-sep" />
      <div className="ctx-status-row">
        {(
          [
            ["playing", "Playing"],
            ["completed", "Done"],
            ["on_hold", "Hold"],
            ["dropped", "Drop"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            className={`ctx-pill ${g.status === val ? "active" : ""}`}
            onClick={async () => {
              const next = g.status === val ? null : val;
              onClose();
              await window.launcher.setStatus(g.id, next);
              await onRefresh();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="ctx-sep" />
      <button
        className="ctx-item"
        onClick={async () => {
          onClose();
          await window.launcher.openFolder(g.id);
        }}
      >
        Open folder
      </button>
      <button
        className="ctx-item danger"
        onClick={async () => {
          onClose();
          await window.launcher.hide(g.id);
          await onRefresh();
        }}
      >
        Hide from library
      </button>
    </div>
  );
}
