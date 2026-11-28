import { useState } from "react";
import brandIcon from "../assets/brand-icon.png";
import { UNCATEGORIZED } from "../lib/library";
import type { Game, Settings } from "../types";

export type ActiveView = "recent" | "grid" | "stats" | "settings";

interface Props {
  view: ActiveView;
  category: string;
  categories: string[];
  games: Game[];
  settings: Settings;
  tileSize: number;
  touch: boolean;
  onSelectRecent: () => void;
  onSelectCategory: (cat: string) => void;
  onSelectSettings: () => void;
  onToggleStats: () => void;
  onTileSizeChange: (size: number) => void;
  onTouchModeChange: (on: boolean) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function Sidebar({
  view,
  category,
  categories,
  games,
  settings,
  tileSize,
  touch,
  onSelectRecent,
  onSelectCategory,
  onSelectSettings,
  onToggleStats,
  onTileSizeChange,
  onTouchModeChange,
  onRefresh,
  onToast,
}: Props) {
  const [newCat, setNewCat] = useState<string | null>(null);
  const [dragCat, setDragCat] = useState<string | null>(null);
  const [dropCat, setDropCat] = useState<string | null>(null);
  const [dropAfter, setDropAfter] = useState(false);

  const visibleCount = games.filter((g) => !g.hidden).length;
  const recentCount = games.filter((g) => !g.hidden && !g.hideFromRecent && g.lastPlayed).length;

  return (
    <aside className="sidebar">
      <div className="brand">
        <img className="brand-icon" src={brandIcon} alt="" />
        <span>Erogo! Launcher</span>
      </div>

      <nav className="cats">
        <button
          className={`cat ${view === "recent" ? "active" : ""}`}
          onClick={onSelectRecent}
        >
          <span className="cat-label">Continue playing</span>
          <span className="cat-count">{recentCount}</span>
        </button>

        <button
          className={`cat ${view === "grid" && category === UNCATEGORIZED ? "active" : ""}`}
          onClick={() => onSelectCategory(UNCATEGORIZED)}
        >
          <span className="cat-label">All</span>
          <span className="cat-count">{visibleCount}</span>
        </button>

        <div className="cats-heading">
          <span>Categories</span>
          <button
            className="cats-add"
            title="New category"
            onClick={() => setNewCat((cur) => (cur === null ? "" : null))}
          >
            +
          </button>
        </div>
        {newCat !== null && (
          <input
            className="cats-new"
            autoFocus
            value={newCat}
            placeholder="New category name"
            onChange={(e) => setNewCat(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === "Escape") return setNewCat(null);
              if (e.key !== "Enter") return;
              const name = newCat.trim();
              if (!name) return setNewCat(null);
              const res = await window.launcher.createCategory(name);
              setNewCat(null);
              if (res?.ok) {
                await onRefresh();
                onSelectCategory(name);
              } else if (res?.error) {
                onToast(res.error);
              }
            }}
            onBlur={() => newCat.trim() === "" && setNewCat(null)}
          />
        )}
        {categories
          .filter((c) => c !== UNCATEGORIZED)
          .map((c) => {
            const count = games.filter((g) => g.category === c && !g.hidden).length;
            return (
              <button
                key={c}
                draggable
                className={`cat ${view === "grid" && category === c ? "active" : ""}${dragCat === c ? " dragging" : ""}${dropCat === c && dragCat !== c ? " drop-target" : ""}`}
                onClick={() => onSelectCategory(c)}
                onDragStart={(e) => {
                  setDragCat(c);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", c);
                }}
                onDragOver={(e) => {
                  if (!dragCat || dragCat === c) return;
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  setDropAfter(e.clientY > box.top + box.height / 2);
                  setDropCat(c);
                }}
                onDragLeave={() => setDropCat((d) => (d === c ? null : d))}
                onDrop={async (e) => {
                  e.preventDefault();
                  const from = dragCat;
                  const after = dropAfter;
                  setDragCat(null);
                  setDropCat(null);
                  if (!from || from === c) return;
                  const order = categories.filter((x) => x !== UNCATEGORIZED && x !== from);
                  const at = order.indexOf(c) + (after ? 1 : 0);
                  order.splice(at, 0, from);
                  await window.launcher.setCategoryOrder(order);
                  await onRefresh();
                }}
                onDragEnd={() => {
                  setDragCat(null);
                  setDropCat(null);
                }}
              >
                <span className="cat-label">{c}</span>
                {count > 0 && <span className="cat-count">{count}</span>}
                {count === 0 && (
                  <button
                    className="cat-del"
                    title={`Delete empty category "${c}"`}
                    onClick={(e) => {
                      e.stopPropagation();
                      window.launcher.deleteCategory(c).then(onRefresh);
                    }}
                  >
                    ×
                  </button>
                )}
              </button>
            );
          })}
      </nav>

      <div className="sidebar-foot">
        <button
          className={`cat ${view === "settings" ? "active" : ""}`}
          onClick={onSelectSettings}
        >
          <span className="cat-label cat-with-icon">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="2" />
              <path d="M8 1.5l1.1 1.9 2.1-.5.4 2.1 1.9 1.1-1.1 1.9 1.1 1.9-1.9 1.1-.4 2.1-2.1-.5L8 14.5l-1.1-1.9-2.1.5-.4-2.1-1.9-1.1 1.1-1.9L2.5 6l1.9-1.1.4-2.1 2.1.5z" />
            </svg>
            Settings
          </span>
        </button>
        <button
          className={`cat ${view === "stats" ? "active" : ""}`}
          onClick={onToggleStats}
        >
          <span className="cat-label cat-with-icon">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 13V8M8 13V3M13 13V6" />
            </svg>
            Stats
          </span>
        </button>
        <div className="sidebar-controls">
          <div className="tile-size">
            <span className="tile-size-label">Tile size</span>
            <input
              type="range"
              min={110}
              max={320}
              step={10}
              value={tileSize}
              style={{
                background: `linear-gradient(to right, var(--accent) ${((tileSize - 110) / 210) * 100}%, color-mix(in srgb, var(--text) 16%, transparent) ${((tileSize - 110) / 210) * 100}%)`,
              }}
              onChange={(e) => onTileSizeChange(Number(e.target.value))}
              onPointerUp={() => window.launcher.setTileSize(tileSize)}
              onKeyUp={() => window.launcher.setTileSize(tileSize)}
              aria-label="Tile size"
            />
          </div>
          <label className="touch-toggle" title="Slide-out sidebar for touch screens">
            <span>Touch mode</span>
            <input
              type="checkbox"
              checked={touch}
              onChange={(e) => onTouchModeChange(e.target.checked)}
            />
            <span className="switch" aria-hidden="true" />
          </label>
        </div>
        <div className="roots">
          {settings.libraryRoots.length === 0 && (
            <div className="root-path">No library set</div>
          )}
        </div>
      </div>
    </aside>
  );
}
