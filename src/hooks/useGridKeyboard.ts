import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Game } from "../types";

interface Options {
  inGrid: boolean;
  visible: Game[];
  focusIndex: number;
  setFocusIndex: Dispatch<SetStateAction<number>>;
  selected: Game | null;
  setSelected: (game: Game | null) => void;
  gridRef: RefObject<HTMLDivElement | null>;
  onLaunch: (game: Game) => void;
}

/** Handles keyboard arrow/Enter and gamepad navigation across the library grid. */
export function useGridKeyboard({
  inGrid,
  visible,
  focusIndex,
  setFocusIndex,
  selected,
  setSelected,
  gridRef,
  onLaunch,
}: Options): void {
  useEffect(() => {
    if (!inGrid || visible.length === 0) return;
    const cols = () => {
      const el = gridRef.current;
      if (!el) return 1;
      const tpl = getComputedStyle(el).gridTemplateColumns;
      return Math.max(1, tpl ? tpl.split(" ").length : 1);
    };
    const move = (dx: number, dy: number) => {
      setFocusIndex((cur) => {
        const c = cols();
        const base = cur < 0 ? 0 : cur;
        const next = cur < 0 ? 0 : Math.min(visible.length - 1, Math.max(0, base + dx + dy * c));
        gridRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
        if (selected && visible[next]) setSelected(visible[next]);
        return next;
      });
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight") { e.preventDefault(); move(1, 0); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); move(-1, 0); }
      else if (e.key === "ArrowDown") { e.preventDefault(); move(0, 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(0, -1); }
      else if (e.key === "Enter" && !selected && focusIndex >= 0 && visible[focusIndex]) {
        e.preventDefault();
        setSelected(visible[focusIndex]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inGrid, visible, focusIndex, selected, setFocusIndex, setSelected, gridRef]);

  useEffect(() => {
    if (!inGrid) return;
    let raf = 0;
    let lastMove = 0;
    let prevA = false;
    let prevB = false;

    const poll = (ts: number) => {
      raf = requestAnimationFrame(poll);
      if (!document.hasFocus() || !navigator.getGamepads) return;
      const gp = navigator.getGamepads().find((g) => g && g.connected);
      if (!gp) return;

      const a = Boolean(gp.buttons[0]?.pressed);
      const b = Boolean(gp.buttons[1]?.pressed);
      if (b && !prevB && selected) setSelected(null);
      if (a && !prevA) {
        if (selected) void onLaunch(selected);
        else if (focusIndex >= 0 && visible[focusIndex]) setSelected(visible[focusIndex]);
      }
      prevA = a;
      prevB = b;

      if (visible.length === 0 || ts - lastMove < 180) return;
      const axX = gp.axes[0] ?? 0;
      const axY = gp.axes[1] ?? 0;
      const dx = gp.buttons[15]?.pressed || axX > 0.55 ? 1 : gp.buttons[14]?.pressed || axX < -0.55 ? -1 : 0;
      const dy = gp.buttons[13]?.pressed || axY > 0.55 ? 1 : gp.buttons[12]?.pressed || axY < -0.55 ? -1 : 0;
      if (dx || dy) {
        lastMove = ts;
        const el = gridRef.current;
        const c = el ? Math.max(1, getComputedStyle(el).gridTemplateColumns.split(" ").length) : 1;
        setFocusIndex((cur) => {
          const next = cur < 0 ? 0 : Math.min(visible.length - 1, Math.max(0, cur + dx + dy * c));
          el?.children[next]?.scrollIntoView({ block: "nearest" });
          if (selected && visible[next]) setSelected(visible[next]);
          return next;
        });
      }
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [inGrid, selected, visible, focusIndex, setFocusIndex, setSelected, gridRef, onLaunch]);
}
