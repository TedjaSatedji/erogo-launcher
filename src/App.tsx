import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Game, MetadataResult, State } from "./types";
import { thumbSrc } from "./types";
import { GameCard } from "./components/GameCard";
import { DetailPanel } from "./components/DetailPanel";
import { MetadataReview } from "./components/MetadataReview";
import { RenameDialog } from "./components/RenameDialog";
import { StatsView } from "./components/StatsView";
import { ContinuePlaying } from "./components/ContinuePlaying";
import { SettingsView } from "./components/SettingsView";
import { Filters, type QuickFilter } from "./components/Filters";
import brandIcon from "./assets/brand-icon.png";

const UNCATEGORIZED = "All";

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [category, setCategory] = useState<string>(UNCATEGORIZED);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Game | null>(null);
  const [scanning, setScanning] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [review, setReview] = useState<MetadataResult[] | null>(null);
  const [showRename, setShowRename] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showRecent, setShowRecent] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  // Inline "new category" field; Electron has no window.prompt.
  const [newCat, setNewCat] = useState<string | null>(null);
  // Category name being dragged, and where it would land.
  const [dragCat, setDragCat] = useState<string | null>(null);
  const [dropCat, setDropCat] = useState<string | null>(null);
  // Landing below the hovered row rather than above it.
  const [dropAfter, setDropAfter] = useState(false);
  const [tileSize, setTileSize] = useState(140);
  const [detailWidth, setDetailWidth] = useState(380);
  const [resizingDetail, setResizingDetail] = useState(false);
  // Touch mode turns the sidebar into a slide-out drawer.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [localeReady, setLocaleReady] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [activeSessions, setActiveSessions] = useState<Record<string, number>>({});
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [focusIndex, setFocusIndex] = useState(-1);
  const [bgPrev, setBgPrev] = useState<string | null>(null);
  const [bgCurr, setBgCurr] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ game: Game; x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const apply = useCallback((next: State) => {
    setState(next);
    setSelected((cur) => (cur ? next.games.find((g) => g.id === cur.id) ?? null : null));
  }, []);

  const refresh = useCallback(async () => apply(await window.launcher.getState()), [apply]);

  useEffect(() => {
    // Let the shell paint before the library round-trip, so the sidebar appears at once.
    const id = requestAnimationFrame(() => void refresh());
    window.launcher.onLibraryUpdated((next) => apply(next as State));
    window.launcher.onMetadataProgress((p) => setProgress(p));
    window.launcher.onGamesAdded((titles) => {
      setToast(
        titles.length === 1 ? `New: ${titles[0]}` : `${titles.length} new games added`,
      );
      setTimeout(() => setToast(null), 4000);
    });
    window.launcher.localeStatus().then((s) => setLocaleReady(s.available));
    window.launcher.getActiveSessions().then(setActiveSessions);
    window.launcher.onActiveSessions(setActiveSessions);
    return () => cancelAnimationFrame(id);
  }, [refresh, apply]);

  // Restore the saved tile size and detail width once the library state arrives.
  useEffect(() => {
    if (state?.settings.tileSize) setTileSize(state.settings.tileSize);
    if (state?.settings.detailWidth) setDetailWidth(state.settings.detailWidth);
  }, [state?.settings.tileSize, state?.settings.detailWidth]);

  useEffect(() => {
    document.documentElement.dataset.theme = state?.settings.theme ?? "rose";
  }, [state?.settings.theme]);

  const addManual = useCallback(async () => {
    const res = await window.launcher.addManual();
    if (res) apply({ settings: state!.settings, games: res.games });
  }, [apply, state]);

  /** Narrow pass: reuses stored VNDB ids, so no searching and no review step. */
  const backfill = useCallback(async () => {
    setFetching(true);
    setProgress({ done: 0, total: 0 });
    try {
      const res = await window.launcher.backfill();
      apply({ settings: state!.settings, games: res.games });
    } finally {
      setFetching(false);
      setProgress(null);
    }
  }, [apply, state]);

  const fetchMetadata = useCallback(async () => {
    setFetching(true);
    setProgress({ done: 0, total: 0 });
    try {
      const res = await window.launcher.fetchMetadata();
      apply({ settings: state!.settings, games: res.games });
      setReview(res.results);
    } finally {
      setFetching(false);
      setProgress(null);
    }
  }, [apply, state]);

  const [scanNotice, setScanNotice] = useState<string | null>(null);

  const chooseLibrary = useCallback(async () => {
    setScanning(true);
    try {
      const next = await window.launcher.addRoot();
      if (next) {
        apply(next);
        setShowRecent(false);
        if (next.addedRoot !== undefined) {
          const n = next.addedCount ?? 0;
          setScanNotice(
            `Added "${next.addedRoot}" — found ${n} game${n === 1 ? "" : "s"}. Wrong layout? Switch its scan mode above.`,
          );
        }
      }
    } finally {
      setScanning(false);
    }
  }, [apply]);

  const rescan = useCallback(async (force = false) => {
    setScanning(true);
    try {
      const next = await window.launcher.rescan(force);
      apply(next);
    } finally {
      setScanning(false);
    }
  }, [apply]);

  const launch = useCallback(
    async (game: Game) => {
      const res = await window.launcher.launch(game.id);
      if (!res.ok) {
        setToast(res.error ?? "Launch failed");
        setTimeout(() => setToast(null), 4000);
      }
      await refresh();
    },
    [refresh],
  );

  const categories = useMemo(() => {
    const set = new Set((state?.games ?? []).filter((g) => !g.hidden).map((g) => g.category));
    // Hand-made categories with no games yet still deserve a slot.
    for (const c of state?.settings.extraCategories ?? []) set.add(c);
    const all = Array.from(set);
    // Saved order first; anything new (a fresh scan, a new folder) lands at the end, alphabetical.
    const order = state?.settings.categoryOrder ?? [];
    const rank = (c: string) => {
      const i = order.indexOf(c);
      return i === -1 ? order.length : i;
    };
    return [
      UNCATEGORIZED,
      ...all.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)),
    ];
  }, [state]);

  const visible = useMemo(() => {
    const all = state?.games ?? [];
    const q = query.trim().toLowerCase();
    // Developer and tags are part of the search so "yuzusoft" or "nakige" finds
    // games whose folder name says nothing. Games with no VNDB block just miss.
    const matches = (g: Game) =>
      !q ||
      g.title.toLowerCase().includes(q) ||
      g.folder.toLowerCase().includes(q) ||
      (g.vndb?.developer ?? "").toLowerCase().includes(q) ||
      (g.vndb?.tags ?? []).some((t) => t.toLowerCase().includes(q));

    const filtered = all.filter((g) => {
      if (g.hidden) return false;
      if (category !== UNCATEGORIZED && g.category !== category) return false;
      if (quickFilter === "favorites" && !g.favorite) return false;
      if (quickFilter === "unplayed" && ((g.playCount ?? 0) > 0 || (g.playtimeSeconds ?? 0) > 0)) return false;
      if (
        (quickFilter === "playing" ||
          quickFilter === "completed" ||
          quickFilter === "on_hold" ||
          quickFilter === "dropped") &&
        g.status !== quickFilter
      ) {
        return false;
      }
      return matches(g);
    });

    const sortBy = state?.settings.sortBy ?? "title";
    const byTitle = (a: Game, b: Game) => a.title.localeCompare(b.title, "en", { sensitivity: "base" });
    // Highest first; unscored games sink to the bottom rather than reading as 0.
    const desc = (pick: (g: Game) => number | null | undefined) => (a: Game, b: Game) =>
      (pick(b) ?? -1) - (pick(a) ?? -1) || byTitle(a, b);
    const text = (pick: (g: Game) => string | null | undefined) => (a: Game, b: Game) =>
      (pick(a) ?? "\uffff").localeCompare(pick(b) ?? "\uffff") || byTitle(a, b);

    const sorters: Record<string, (a: Game, b: Game) => number> = {
      title: byTitle,
      score: desc((g) => g.vndb?.rating),
      released: text((g) => g.vndb?.released),
      length: desc((g) => g.vndb?.lengthMinutes),
      developer: text((g) => g.vndb?.developer),
      recent: desc((g) => g.lastPlayed),
      playtime: desc((g) => g.playtimeSeconds),
    };
    return [...filtered].sort(sorters[sortBy] ?? byTitle);
  }, [state, category, query, quickFilter]);

  // A pick in the drawer always ends with the drawer closed.
  // Must sit above the `!state` return, or the hook count changes between renders.
  useEffect(() => setDrawerOpen(false), [category, showRecent, showStats, showSettings]);
  useEffect(() => setFocusIndex(-1), [category, query, quickFilter, showRecent, showStats, showSettings]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
    };
  }, [ctxMenu]);

  const inGrid = !showRecent && !showStats && !showSettings && !review && !showRename;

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
  }, [inGrid, visible, focusIndex, selected]);

  useEffect(() => {
    if (showRecent || showStats || showSettings || review || showRename) return;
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
        if (selected) void launch(selected);
        else if (inGrid && focusIndex >= 0 && visible[focusIndex]) setSelected(visible[focusIndex]);
      }
      prevA = a;
      prevB = b;

      if (!inGrid || visible.length === 0 || ts - lastMove < 180) return;
      const axX = gp.axes[0] ?? 0;
      const axY = gp.axes[1] ?? 0;
      const dx = (gp.buttons[15]?.pressed || axX > 0.55) ? 1 : (gp.buttons[14]?.pressed || axX < -0.55) ? -1 : 0;
      const dy = (gp.buttons[13]?.pressed || axY > 0.55) ? 1 : (gp.buttons[12]?.pressed || axY < -0.55) ? -1 : 0;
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
  }, [inGrid, selected, visible, focusIndex, showRecent, showStats, showSettings, review, showRename, launch]);

  const bgSrc = useMemo(() => {
    if (!state) return null;
    const mode = state.settings.backgroundMode ?? "none";
    if (mode === "static") return state.settings.backgroundImage ?? null;
    if (mode === "dynamic") {
      const focused = inGrid && focusIndex >= 0 ? visible[focusIndex] : null;
      const active = selected ?? focused;
      if (active?.cover) return thumbSrc(active.cover);
      const recentWithCover = [...state.games]
        .filter((g) => !g.hidden && g.cover && g.lastPlayed)
        .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))[0];
      const fallback = recentWithCover ?? state.games.find((g) => !g.hidden && g.cover);
      return fallback?.cover ? thumbSrc(fallback.cover) : null;
    }
    return null;
  }, [state, selected, inGrid, focusIndex, visible]);

  const bgCurrRef = useRef<string | null>(null);

  useEffect(() => {
    if (bgSrc === bgCurrRef.current) return;
    setBgPrev(bgCurrRef.current);
    bgCurrRef.current = bgSrc;
    setBgCurr(bgSrc);
  }, [bgSrc]);

  if (!state) return null;

  const hasRoot = state.settings.libraryRoots.length > 0;
  const touch = state.settings.touchMode === true;
  const setTouchMode = async (on: boolean) => {
    setDrawerOpen(false);
    await window.launcher.setTouchMode(on);
    await refresh();
  };

  const bgBlur = state.settings.backgroundBlur ?? 5;
  const bgOpacity = state.settings.backgroundOpacity ?? 42;
  const effectiveOpacity =
    (state.settings.theme === "light" || state.settings.theme === "cream" ? bgOpacity * 0.68 : bgOpacity) / 100;

  const showDetail = !showSettings && !showStats && (!touch || Boolean(selected));

  return (
    <div
      className={`app ${touch ? "touch" : ""} ${drawerOpen ? "drawer-open" : ""} ${bgCurr || bgPrev ? "has-bg" : ""} ${showDetail ? "has-detail" : ""} ${resizingDetail ? "resizing-detail" : ""}`}
      style={{ ["--detail-width" as string]: `${detailWidth}px` }}
    >
      {(bgCurr || bgPrev) && (
        <div className="app-bg" aria-hidden="true">
          <div
            className="app-bg-layer"
            style={{ filter: `blur(${bgBlur}px) saturate(1.15)`, opacity: effectiveOpacity }}
          >
            {bgPrev && <img className="app-bg-img app-bg-fade-out" src={bgPrev} alt="" />}
            {bgCurr && (
              <img
                key={bgCurr}
                className="app-bg-img app-bg-fade-in"
                src={bgCurr}
                alt=""
                onAnimationEnd={() => setBgPrev(null)}
              />
            )}
          </div>
          <div className="app-bg-scrim" />
        </div>
      )}
      {touch && drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
      )}
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-icon" src={brandIcon} alt="" />
          <span>Erogo! Launcher</span>
        </div>

        <nav className="cats">
          {/* Section 1: things you did, not categories. */}
          <button
            className={`cat ${showRecent ? "active" : ""}`}
            onClick={() => {
              setShowRecent(true);
              setShowStats(false);
              setShowSettings(false);
              setQuery("");
            }}
          >
            <span className="cat-label">Continue playing</span>
            <span className="cat-count">
              {state.games.filter((g) => !g.hidden && !g.hideFromRecent && g.lastPlayed).length}
            </span>
          </button>

          <button
            className={`cat ${!showRecent && !showStats && !showSettings && category === UNCATEGORIZED ? "active" : ""}`}
            onClick={() => {
              setShowRecent(false);
              setShowStats(false);
              setShowSettings(false);
              setCategory(UNCATEGORIZED);
            }}
          >
            <span className="cat-label">All</span>
            <span className="cat-count">{state.games.filter((g) => !g.hidden).length}</span>
          </button>

          {/* Section 2: categories, which are labels the user controls. */}
          <div className="cats-heading">
            <span>Categories</span>
            <button
              className="cats-add"
              title="New category"
              // toggle, so a second click closes the field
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
                  await refresh();
                  setShowRecent(false);
                  setShowStats(false);
                  setShowSettings(false);
                  setCategory(name);
                } else if (res?.error) {
                  setToast(res.error);
                }
              }}
              onBlur={() => newCat.trim() === "" && setNewCat(null)}
            />
          )}
          {categories
            .filter((c) => c !== UNCATEGORIZED)
            .map((c) => {
              const count = state.games.filter((g) => g.category === c && !g.hidden).length;
              return (
                <button
                  key={c}
                  draggable
                  className={`cat ${!showRecent && !showStats && !showSettings && category === c ? "active" : ""}${dragCat === c ? " dragging" : ""}${dropCat === c && dragCat !== c ? " drop-target" : ""}`}
                  onClick={() => {
                    setShowRecent(false);
                    setShowStats(false);
                    setShowSettings(false);
                    setCategory(c);
                  }}
                  onDragStart={(e) => {
                    setDragCat(c);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", c); // Firefox needs a payload
                  }}
                  onDragOver={(e) => {
                    if (!dragCat || dragCat === c) return;
                    e.preventDefault();
                    // Past the midpoint the dragged item lands after this one,
                    // so the first/last rows are reachable.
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
                    await refresh();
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
                        window.launcher.deleteCategory(c).then(refresh);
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
            className={`cat ${showSettings ? "active" : ""}`}
            onClick={() => {
              setShowSettings(true);
              setShowStats(false);
              setShowRecent(false);
            }}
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
            className={`cat ${showStats ? "active" : ""}`}
            onClick={() => {
              setShowStats((s) => !s);
              setShowRecent(false);
              setShowSettings(false);
            }}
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
                onChange={(e) => setTileSize(Number(e.target.value))}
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
                onChange={(e) => setTouchMode(e.target.checked)}
              />
              <span className="switch" aria-hidden="true" />
            </label>
          </div>
          <div className="roots">
            {state.settings.libraryRoots.length === 0 && (
              <div className="root-path">No library set</div>
            )}
          </div>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          {touch && (
            <button
              className="hamburger"
              title="Menu"
              aria-label="Open menu"
              onClick={() => setDrawerOpen((o) => !o)}
            >
              ☰
            </button>
          )}
          <input
            className="search"
            placeholder="Search title, developer or tag…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={showStats || showRecent || showSettings ? { visibility: "hidden" } : undefined}
          />
          {!showStats && !showRecent && !showSettings && (
            <Filters
              games={state.games}
              sortBy={state.settings.sortBy ?? "title"}
              onSort={async (next) => {
                await window.launcher.setSort(next);
                await refresh();
              }}
              quickFilter={quickFilter}
              onQuickFilter={setQuickFilter}
              canRandom={visible.length > 0}
              onRandom={() => {
                if (visible.length === 0) return;
                const pick = visible[Math.floor(Math.random() * visible.length)];
                if (pick) setSelected(pick);
              }}
            />
          )}
          <span className="result-count">
            {showSettings
              ? "settings"
              : showStats
                ? `${state.games.filter((g) => !g.hidden).length} games`
                : showRecent
                  ? `${state.games.filter((g) => !g.hidden && !g.hideFromRecent && g.lastPlayed).length} played`
                  : `${visible.length} games`}
          </span>
        </header>

        {!localeReady && (
          <div className="banner">
            Locale Emulator not found — JP-locale launching is off.
            <button className="btn tiny" onClick={() => window.launcher.chooseLocalePath().then((r) => r && setLocaleReady(true))}>
              Set LEProc.exe
            </button>
          </div>
        )}

        {showSettings ? (
          <div className="content-scroll">
            <SettingsView
              settings={state.settings}
              games={state.games}
              offlineRoots={state.offlineRoots ?? []}
              skippedFolders={state.skippedFolders ?? []}
              scanNotice={scanNotice}
              scanning={scanning}
              fetching={fetching}
              progress={progress}
              localeReady={localeReady}
              onAddRoot={chooseLibrary}
              onRemoveRoot={(root) => window.launcher.removeRoot(root).then(apply)}
              onSetRootMode={async (root, mode) => {
                setScanning(true);
                try {
                  const next = await window.launcher.setRootMode(root, mode);
                  apply(next);
                } finally {
                  setScanning(false);
                }
              }}
              onIgnoreFolder={(folderPath) => window.launcher.ignoreFolder(folderPath).then(apply)}
              onAddSkippedExe={(folderPath, parentFolder) =>
                window.launcher.addSkippedExe(folderPath, parentFolder).then((next) => next && apply(next))
              }
              onRescan={rescan}
              onFetchMetadata={fetchMetadata}
              onBackfill={backfill}
              missingDetails={state.games.filter((g) => g.vndbId && !g.vndb).length}
              onRenameFolders={() => setShowRename(true)}
              onSetLocalePath={() =>
                window.launcher.chooseLocalePath().then((r) => r && setLocaleReady(true))
              }
              onAddManual={addManual}
              onSetTheme={async (theme) => {
                await window.launcher.setTheme(theme);
                await refresh();
              }}
              onSetBackgroundMode={async (mode) => {
                await window.launcher.setBackgroundMode(mode);
                await refresh();
              }}
              onSetBackgroundBlur={async (blur) => {
                await window.launcher.setBackgroundBlur(blur);
                await refresh();
              }}
              onSetBackgroundOpacity={async (opacity) => {
                await window.launcher.setBackgroundOpacity(opacity);
                await refresh();
              }}
              onChooseBackground={async () => {
                const res = await window.launcher.chooseBackground();
                if (res) await refresh();
              }}
              onBackupImported={(next) => apply(next)}
            />
          </div>
        ) : showStats ? (
          <StatsView
            games={state.games}
            onPick={(g) => { setShowStats(false); setSelected(g); }}
            onUnhide={refresh}
          />
        ) : !hasRoot && state.games.length === 0 ? (
          <div className="empty">
            <h2>Add your VN library</h2>
            <p>
              Put your VNs in a folder and add it here. You can put them in subfolders if you
              want to categorize them automatically.
            </p>
            <button className="btn primary" onClick={chooseLibrary}>
              Add library folder
            </button>
          </div>
        ) : showRecent ? (
          <div className="content-scroll">
            <ContinuePlaying
              games={state.games}
              activeSessions={activeSessions}
              onSelect={setSelected}
              onLaunch={launch}
              onContextMenu={(game, e) => setCtxMenu({ game, x: e.clientX, y: e.clientY })}
              tileSize={tileSize}
            />
          </div>
        ) : visible.length === 0 ? (
          <div className="empty">
            <h2>Nothing here</h2>
            <p>{state.games.length === 0 ? "The scan found no games. Is the exe deeper than 3 folders?" : "No matches for this filter."}</p>
          </div>
        ) : (
          <div className="content-scroll">
            <div
              ref={gridRef}
              className="grid"
              style={{ gridTemplateColumns: `repeat(auto-fill, ${tileSize}px)` }}
            >
              {visible.map((g, i) => (
                <GameCard
                  key={g.id}
                  game={g}
                  sortBy={state.settings.sortBy ?? "title"}
                  playing={Boolean(activeSessions[g.id])}
                  focused={i === focusIndex}
                  onSelect={() => {
                    setFocusIndex(i);
                    setSelected(g);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setFocusIndex(i);
                    setCtxMenu({ game: g, x: e.clientX, y: e.clientY });
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </main>

      {showDetail && (
        <>
          <div
            className="detail-resizer"
            title="Drag to resize"
            onPointerDown={(e) => {
              e.preventDefault();
              setResizingDetail(true);
              const startX = e.clientX;
              const startW = detailWidth;
              let latest = startW;
              const onMove = (ev: PointerEvent) => {
                latest = Math.min(560, Math.max(300, Math.round(startW + (startX - ev.clientX))));
                setDetailWidth(latest);
              };
              const onUp = () => {
                setResizingDetail(false);
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                void window.launcher.setDetailWidth(latest);
              };
              window.addEventListener("pointermove", onMove);
              window.addEventListener("pointerup", onUp);
            }}
          />
          {selected ? (
            <DetailPanel
              game={selected}
              allCategories={categories.filter((c) => c !== UNCATEGORIZED)}
              playingSince={activeSessions[selected.id] ?? null}
              onClose={() => setSelected(null)}
              onLaunch={() => launch(selected)}
              onChanged={refresh}
              applyGames={(games) => apply({ settings: state.settings, games })}
            />
          ) : (
            <aside className="detail detail-empty">
              <div className="skel-cover" />
              <div className="skel-line lg" />
              <div className="skel-line sm" />
              <div className="skel-grid">
                <div className="skel-box" />
                <div className="skel-box" />
                <div className="skel-box" />
                <div className="skel-box" />
              </div>
              <div className="skel-btn" />
              <p className="detail-empty-hint">Select a game to view details</p>
            </aside>
          )}
        </>
      )}

      {review && (
        <MetadataReview
          results={review}
          onClose={() => setReview(null)}
          onApply={async (id, match) => {
            const res = await window.launcher.applyMetadata(id, match);
            apply({ settings: state.settings, games: res.games });
          }}
        />
      )}

      {showRename && (
        <RenameDialog
          onClose={() => setShowRename(false)}
          onApplied={(games) => {
            apply({ settings: state.settings, games: games as State["games"] });
          }}
        />
      )}

      {ctxMenu && (
        <div
          className="ctx-menu"
          style={{
            left: Math.min(ctxMenu.x, window.innerWidth - 210),
            top: Math.min(ctxMenu.y, window.innerHeight - 240),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="ctx-item primary"
            onClick={() => {
              const g = ctxMenu.game;
              setCtxMenu(null);
              void launch(g);
            }}
          >
            ▶ Play
          </button>
          <button
            className="ctx-item"
            onClick={async () => {
              const g = ctxMenu.game;
              setCtxMenu(null);
              await window.launcher.setFavorite(g.id, !g.favorite);
              await refresh();
            }}
          >
            {ctxMenu.game.favorite ? "★ Unfavorite" : "☆ Favorite"}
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
                className={`ctx-pill ${ctxMenu.game.status === val ? "active" : ""}`}
                onClick={async () => {
                  const g = ctxMenu.game;
                  const next = g.status === val ? null : val;
                  setCtxMenu(null);
                  await window.launcher.setStatus(g.id, next);
                  await refresh();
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
              const g = ctxMenu.game;
              setCtxMenu(null);
              await window.launcher.openFolder(g.id);
            }}
          >
            Open folder
          </button>
          <button
            className="ctx-item danger"
            onClick={async () => {
              const g = ctxMenu.game;
              setCtxMenu(null);
              await window.launcher.hide(g.id);
              await refresh();
            }}
          >
            Hide from library
          </button>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
