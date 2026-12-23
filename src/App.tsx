import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppBackground } from "./components/AppBackground";
import { ContextMenu, type ContextMenuState } from "./components/ContextMenu";
import { ContinuePlaying } from "./components/ContinuePlaying";
import { DetailPanel } from "./components/DetailPanel";
import { Filters, type QuickFilter } from "./components/Filters";
import { GameCard } from "./components/GameCard";
import { MetadataReview } from "./components/MetadataReview";
import { RenameDialog } from "./components/RenameDialog";
import { SettingsView } from "./components/SettingsView";
import { Sidebar, type ActiveView } from "./components/Sidebar";
import { StatsView } from "./components/StatsView";
import { useGridKeyboard } from "./hooks/useGridKeyboard";
import { computeCategories, filterGames, sortGames, UNCATEGORIZED } from "./lib/library";
import type { DiscordRpcStatus, Game, MetadataResult, State, UpdateStatus } from "./types";
import { isCoverBlurred, thumbSrc } from "./types";

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [view, setView] = useState<ActiveView>("recent");
  const [category, setCategory] = useState<string>(UNCATEGORIZED);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Game | null>(null);
  const [scanning, setScanning] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [review, setReview] = useState<MetadataResult[] | null>(null);
  const [showRename, setShowRename] = useState(false);
  const [tileSize, setTileSize] = useState(140);
  const [detailWidth, setDetailWidth] = useState(380);
  const [resizingDetail, setResizingDetail] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [localeReady, setLocaleReady] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [activeSessions, setActiveSessions] = useState<Record<string, number>>({});
  const [discordStatus, setDiscordStatus] = useState<DiscordRpcStatus>({ state: "disabled" });
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [dismissedUpdateKey, setDismissedUpdateKey] = useState<string | null>(null);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [focusIndex, setFocusIndex] = useState(-1);
  const [bgPrev, setBgPrev] = useState<string | null>(null);
  const [bgCurr, setBgCurr] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollIdRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  }, []);

  const apply = useCallback((next: State) => {
    setState(next);
    setSelected((cur) => (cur ? next.games.find((g) => g.id === cur.id) ?? null : null));
  }, []);

  const refresh = useCallback(async () => apply(await window.launcher.getState()), [apply]);

  useEffect(() => {
    const id = requestAnimationFrame(() => void refresh());
    window.launcher.onLibraryUpdated((next) => apply(next as State));
    window.launcher.onMetadataProgress((p) => setProgress(p));
    window.launcher.onGamesAdded((titles) => {
      showToast(titles.length === 1 ? `New: ${titles[0]}` : `${titles.length} new games added`);
    });
    window.launcher.localeStatus().then((s) => setLocaleReady(s.available));
    window.launcher.getActiveSessions().then(setActiveSessions);
    window.launcher.onActiveSessions(setActiveSessions);
    window.launcher.getDiscordStatus().then(setDiscordStatus);
    window.launcher.onDiscordStatus(setDiscordStatus);
    window.launcher.getUpdateStatus().then(setUpdateStatus);
    window.launcher.onUpdateStatus(setUpdateStatus);
    return () => cancelAnimationFrame(id);
  }, [refresh, apply, showToast]);

  useEffect(() => {
    if (state?.settings.tileSize) setTileSize(state.settings.tileSize);
    if (state?.settings.detailWidth) setDetailWidth(state.settings.detailWidth);
  }, [state?.settings.tileSize, state?.settings.detailWidth]);

  useLayoutEffect(() => {
    if (!state) return;
    const theme = state.settings.theme ?? "rose";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("erogo:theme", theme);
    } catch {
      /* ignore storage errors */
    }
  }, [state]);

  const addManual = useCallback(async () => {
    const res = await window.launcher.addManual();
    if (res) apply({ settings: state!.settings, games: res.games });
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

  const chooseLibrary = useCallback(async () => {
    setScanning(true);
    try {
      const next = await window.launcher.addRoot();
      if (next) {
        apply(next);
        setView("grid");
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

  const rescan = useCallback(
    async (force = false) => {
      setScanning(true);
      try {
        const next = await window.launcher.rescan(force);
        apply(next);
      } finally {
        setScanning(false);
      }
    },
    [apply],
  );

  const launch = useCallback(
    async (game: Game) => {
      const res = await window.launcher.launch(game.id);
      if (!res.ok) showToast(res.error ?? "Launch failed");
      await refresh();
    },
    [refresh, showToast],
  );

  const stop = useCallback(
    async (game: Game) => {
      const res = await window.launcher.stop(game.id);
      if (!res.ok) showToast(res.error ?? "Failed to stop game");
      await refresh();
    },
    [refresh, showToast],
  );

  const categories = useMemo(
    () => (state ? computeCategories(state.games, state.settings) : [UNCATEGORIZED]),
    [state],
  );

  const visible = useMemo(() => {
    if (!state) return [];
    const filtered = filterGames(state.games, { category, quickFilter, query });
    return sortGames(filtered, state.settings.sortBy ?? "title");
  }, [state, category, query, quickFilter]);

  useEffect(() => setDrawerOpen(false), [category, view]);
  useEffect(() => setFocusIndex(-1), [category, query, quickFilter, view]);
  useEffect(() => {
    if (view !== "grid" || !pendingScrollIdRef.current) return;
    const targetId = pendingScrollIdRef.current;
    const idx = visible.findIndex((g) => g.id === targetId);
    if (idx < 0) return;
    pendingScrollIdRef.current = null;
    setFocusIndex(idx);
    const raf = requestAnimationFrame(() => {
      gridRef.current?.children[idx]?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(raf);
  }, [view, visible]);

  const inGrid = view === "grid" && !review && !showRename;

  useGridKeyboard({
    inGrid,
    visible,
    focusIndex,
    setFocusIndex,
    selected,
    setSelected,
    gridRef,
    onLaunch: launch,
  });

  const bgSrc = useMemo(() => {
    if (!state) return null;
    const mode = state.settings.backgroundMode ?? "none";
    if (mode === "static") return state.settings.backgroundImage ?? null;
    if (mode === "dynamic") {
      const blur = Boolean(state.settings.blur18Plus);
      const focused = inGrid && focusIndex >= 0 ? visible[focusIndex] : null;
      const active = selected ?? focused;
      if (active?.cover && !isCoverBlurred(active, blur)) return thumbSrc(active.cover);
      const recentWithCover = [...state.games]
        .filter((g) => !g.hidden && g.cover && g.lastPlayed && !isCoverBlurred(g, blur))
        .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))[0];
      const fallback =
        recentWithCover ?? state.games.find((g) => !g.hidden && g.cover && !isCoverBlurred(g, blur));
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
  const blur18Plus = Boolean(state.settings.blur18Plus);
  const touch = state.settings.touchMode === true;
  const bgBlur = state.settings.backgroundBlur ?? 5;
  const bgOpacity = state.settings.backgroundOpacity ?? 42;
  const effectiveOpacity =
    (state.settings.theme === "light" || state.settings.theme === "cream"
      ? bgOpacity * 0.68
      : bgOpacity) / 100;
  const showDetail = view !== "settings" && view !== "stats" && (!touch || Boolean(selected));
  const updateKey = updateStatus ? `${updateStatus.state}:${updateStatus.latestVersion ?? ""}` : null;
  const showUpdateBanner =
    Boolean(updateStatus) &&
    (updateStatus!.state === "available" ||
      updateStatus!.state === "downloading" ||
      updateStatus!.state === "downloaded") &&
    dismissedUpdateKey !== updateKey;

  const setTouchMode = async (on: boolean) => {
    setDrawerOpen(false);
    await window.launcher.setTouchMode(on);
    await refresh();
  };

  return (
    <div
      className={`app ${touch ? "touch" : ""} ${drawerOpen ? "drawer-open" : ""} ${bgCurr || bgPrev ? "has-bg" : ""} ${showDetail ? "has-detail" : ""} ${resizingDetail ? "resizing-detail" : ""}`}
      style={{ ["--detail-width" as string]: `${detailWidth}px` }}
    >
      <AppBackground
        bgCurr={bgCurr}
        bgPrev={bgPrev}
        blur={bgBlur}
        opacity={effectiveOpacity}
        onFadeDone={() => setBgPrev(null)}
      />

      {touch && drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
      )}

      <Sidebar
        view={view}
        category={category}
        categories={categories}
        games={state.games}
        settings={state.settings}
        tileSize={tileSize}
        touch={touch}
        onSelectRecent={() => {
          setView("recent");
          setQuery("");
        }}
        onSelectCategory={(cat) => {
          setView("grid");
          setCategory(cat);
        }}
        onSelectSettings={() => setView("settings")}
        onToggleStats={() => setView((v) => (v === "stats" ? "grid" : "stats"))}
        onTileSizeChange={setTileSize}
        onTouchModeChange={setTouchMode}
        onRefresh={refresh}
        onToast={showToast}
      />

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
            style={view !== "grid" ? { visibility: "hidden" } : undefined}
          />
          {view === "grid" && (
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
            {view === "settings"
              ? "settings"
              : view === "stats"
                ? `${state.games.filter((g) => !g.hidden).length} games`
                : view === "recent"
                  ? `${state.games.filter((g) => !g.hidden && !g.hideFromRecent && g.lastPlayed).length} played`
                  : `${visible.length} games`}
          </span>
        </header>

        {!localeReady && (
          <div className="banner">
            Locale Emulator not found — JP-locale launching is off.
            <button
              className="btn tiny"
              onClick={() => window.launcher.chooseLocalePath().then((r) => r && setLocaleReady(true))}
            >
              Set LEProc.exe
            </button>
          </div>
        )}

        {showUpdateBanner && updateStatus && (
          <div className="banner update-banner">
            {updateStatus.state === "available" && updateStatus.portable ? (
              <>
                <span>
                  Update v{updateStatus.latestVersion} is available (portable build).
                </span>
                <div className="banner-actions">
                  <button
                    className="btn tiny primary"
                    onClick={() => {
                      if (updateStatus.releaseUrl) {
                        void window.launcher.openExternal(updateStatus.releaseUrl);
                      }
                    }}
                  >
                    Download from GitHub
                  </button>
                  <button
                    className="btn tiny"
                    aria-label="Dismiss update notice"
                    onClick={() => setDismissedUpdateKey(updateKey)}
                  >
                    ×
                  </button>
                </div>
              </>
            ) : updateStatus.state === "available" ? (
              <>
                <span>Update v{updateStatus.latestVersion} is available.</span>
                <div className="banner-actions">
                  <button
                    className="btn tiny primary"
                    onClick={() => void window.launcher.downloadUpdate()}
                  >
                    Download
                  </button>
                  <button
                    className="btn tiny"
                    aria-label="Dismiss update notice"
                    onClick={() => setDismissedUpdateKey(updateKey)}
                  >
                    ×
                  </button>
                </div>
              </>
            ) : updateStatus.state === "downloading" ? (
              <>
                <span>
                  Downloading update v{updateStatus.latestVersion}… {updateStatus.progress ?? 0}%
                </span>
                <div className="banner-actions">
                  <div className="update-progress" aria-label="Download progress">
                    <div
                      className="update-progress-bar"
                      style={{ width: `${updateStatus.progress ?? 0}%` }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <span>Update v{updateStatus.latestVersion} is ready to install.</span>
                <div className="banner-actions">
                  <button
                    className="btn tiny primary"
                    onClick={() => void window.launcher.installUpdate()}
                  >
                    Restart &amp; Update
                  </button>
                  <button
                    className="btn tiny"
                    aria-label="Dismiss update notice"
                    onClick={() => setDismissedUpdateKey(updateKey)}
                  >
                    ×
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {view === "settings" ? (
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
              onIgnoreFolder={(folder) => window.launcher.ignoreFolder(folder).then(apply)}
              onAddSkippedExe={async (folder, parent) => {
                const next = await window.launcher.addSkippedExe(folder, parent);
                if (next) apply(next);
              }}
              onRescan={rescan}
              onFetchMetadata={fetchMetadata}
              onRenameFolders={() => setShowRename(true)}
              onSetLocalePath={() =>
                window.launcher.chooseLocalePath().then((r) => r && setLocaleReady(true))
              }
              onAddManual={addManual}
              onSetTheme={async (theme) => {
                await window.launcher.setTheme(theme);
                await refresh();
              }}
              onSetBlur18Plus={async (on) => {
                await window.launcher.setBlur18Plus(on);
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
              onChooseBackground={() => window.launcher.chooseBackground().then(refresh)}
              discordStatus={discordStatus}
              onSetDiscordRpc={async (patch) => {
                const res = await window.launcher.setDiscordRpc(patch);
                if (res?.status) setDiscordStatus(res.status);
                await refresh();
              }}
              onSetAutoDetect={async (on) => {
                await window.launcher.setAutoDetect(on);
                await refresh();
              }}
              updateStatus={updateStatus}
              onCheckUpdates={async () => {
                const next = await window.launcher.checkForUpdates();
                setUpdateStatus(next);
              }}
              onDownloadUpdate={async () => {
                const next = await window.launcher.downloadUpdate();
                setUpdateStatus(next);
              }}
              onInstallUpdate={() => void window.launcher.installUpdate()}
              onSetAutoCheckUpdates={async (on) => {
                await window.launcher.setAutoCheckUpdates(on);
                await refresh();
              }}
              onBackupImported={(s) => apply(s)}
            />
          </div>
        ) : view === "stats" ? (
          <div className="content-scroll">
            <StatsView
              games={state.games}
              activeSessions={activeSessions}
              blur18Plus={blur18Plus}
              onPick={(g) => {
                pendingScrollIdRef.current = g.id;
                if (category !== UNCATEGORIZED && category !== g.category) {
                  setCategory(UNCATEGORIZED);
                }
                if (query) setQuery("");
                if (quickFilter !== "all") setQuickFilter("all");
                setSelected(g);
                setView("grid");
              }}
              onUnhide={refresh}
            />
          </div>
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
        ) : view === "recent" ? (
          <div className="content-scroll">
            <ContinuePlaying
              games={state.games}
              activeSessions={activeSessions}
              blur18Plus={blur18Plus}
              onSelect={setSelected}
              onLaunch={(g) => {
                setSelected(g);
                void launch(g);
              }}
              onStop={stop}
              onContextMenu={(game, e) => setCtxMenu({ game, x: e.clientX, y: e.clientY })}
              tileSize={tileSize}
            />
          </div>
        ) : visible.length === 0 ? (
          <div className="empty">
            <h2>Nothing here</h2>
            <p>
              {state.games.length === 0
                ? "The scan found no games. Is the exe deeper than 3 folders?"
                : "No matches for this filter."}
            </p>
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
                  blur18Plus={blur18Plus}
                  onSelect={() => {
                    setFocusIndex(i);
                    setSelected(g);
                  }}
                  onLaunch={() => {
                    setFocusIndex(i);
                    setSelected(g);
                    if (!activeSessions[g.id]) void launch(g);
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
              games={state.games}
              allCategories={categories.filter((c) => c !== UNCATEGORIZED)}
              playingSince={activeSessions[selected.id] ?? null}
              blur18Plus={blur18Plus}
              onClose={() => setSelected(null)}
              onSelectGame={setSelected}
              onLaunch={() => launch(selected)}
              onStop={() => void stop(selected)}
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
        <ContextMenu
          menu={ctxMenu}
          playing={Boolean(activeSessions[ctxMenu.game.id])}
          onClose={() => setCtxMenu(null)}
          onLaunch={(g) => void launch(g)}
          onStop={(g) => void stop(g)}
          onRefresh={refresh}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
