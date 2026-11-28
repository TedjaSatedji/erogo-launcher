# Architecture

Erogo! Launcher is an Electron + React + TypeScript desktop application organized around a strict separation between the **Electron main process** (filesystem, scanning, persistence, process tracking, network APIs) and the **React renderer** (filtering, sorting, UI state, presentation), connected through a typed `contextBridge` preload API.

## Directory Map

```
electron/
  types.ts          Canonical domain types shared with src/types.ts
  main.ts           App lifecycle, window creation, rescan orchestration, PlaytimeTracker
  context.ts        AppContext dependency container & shared game/VNDB helpers
  protocols.ts      Custom protocol handlers (app://, game-cover://, game-thumb://, app-bg://)
  covers.ts         Cover file lookup, renaming, dimension validation, download
  preload.ts        Typed IPC bridge exposed as window.launcher
  scan.ts           Library folder walker, mtime scan cache, exe heuristics
  pick.ts           Executable selection and filename noise stripping
  store.ts          Atomic JSON persistence and rescan metadata/relink merging
  playtime.ts       Child-process & polling playtime tracker
  locale.ts         Locale Emulator discovery and launch wrapper
  vndb.ts           VNDB Kana API client (search, release age rating, relations, screenshots, cast)
  rename.ts         Pure folder-rename planner and Windows filename sanitizer
  ipc/
    library.ts      state:get, library:* handlers
    games.ts        game:* handlers, playtime:get-active
    settings.ts     settings:*, category:*, locale:*, shell:open-external
    metadata.ts     metadata:*, rename:* handlers
    backup.ts       backup:export, backup:import

src/
  types.ts          Re-exports electron/types.ts + renderer display helpers (blur, age rating, playtime)
  App.tsx           Top-level state & view router (ActiveView: recent | grid | stats | settings)
  lib/
    library.ts      Pure category computation, filtering, and sorting
    format.ts       Path shortening, session timer, relative time formatting
  hooks/
    useGridKeyboard.ts  Arrow-key and gamepad navigation for the library grid
  components/
    Sidebar.tsx         Category list with drag-and-drop reorder, tile slider, touch toggle
    AppBackground.tsx   Blurred dynamic/static background layer with cross-fade
    ContextMenu.tsx     Right-click quick-action menu for game cards
    Filters.tsx         Quick filter (status, favorites, age rating) and sort picker
    GameCard.tsx        Library grid tile with cover blur and badges
    ContinuePlaying.tsx Recently played hero & shelf
    DetailPanel.tsx     3-tab game inspector (Overview | Progress | Manage)
    VndbInfo.tsx        VNDB facts, tags, screenshot strip + lightbox, related titles
    RouteList.tsx       Manual route checklist with VNDB cast suggestions
    MetadataSearch.tsx  Per-game manual VNDB lookup
    MetadataReview.tsx  Batch metadata match review modal
    RenameDialog.tsx    Batch folder-rename preview & apply modal
    StatsView.tsx       Library statistics & hidden-games manager
    SettingsView.tsx    3-tab settings (Appearance | Library | System)
  styles.css        Ordered entry point importing src/styles/*.css partials
  styles/
    base.css        Root tokens, resets, sidebar, buttons
    library.css     Content area, topbar, filters, game cards, empty state
    detail.css      Detail panel, locale toggle, route checklist
    modals.css      Metadata review, per-game search, rename dialog
    vndb.css        VNDB info, relations, screenshots, lightbox, switches, tabs
    views.css       Stats, Continue Playing, Settings, toast, touch base
    themes.css      Color themes, blurred background layer, appearance sliders
    polish.css      Control polish, hero showcase, docked detail sidebar, touch overrides

tests/              Node built-in test runner (*.test.mjs) against dist-electron/*.js
scripts/            Standalone maintenance/packaging scripts (e.g. refresh-vndb.mjs)
```

## Key Design Decisions

1. **Single Source of Truth for Types**: Domain interfaces live in `electron/types.ts` and are re-exported by `src/types.ts` and the Electron backend modules so main, preload, and renderer cannot drift.
2. **Dependency-Injected IPC Modules**: `electron/main.ts` constructs an `AppContext` (`electron/context.ts`) and passes it to focused `register*Ipc(ctx)` modules under `electron/ipc/`.
3. **Pure Logic Separation**: Scanning (`scan.ts`), exe picking (`pick.ts`), renaming (`rename.ts`), store merging (`store.ts`), and library filtering/sorting (`src/lib/library.ts`) are pure or filesystem-isolated so they are easy to reason about and unit-test without launching Electron.
4. **Atomic Persistence**: `saveStore()` serializes concurrent writes and writes via temp-file + rename so `library.json` cannot be half-written.

## Verification Commands

```powershell
npm run typecheck   # TypeScript check for both renderer (tsconfig.json) and main (tsconfig.electron.json)
npm run build       # Production Vite bundle + Electron TypeScript compile
npm test            # Run all unit tests in tests/*.test.mjs
npm run package     # Build and package Windows NSIS installer via electron-builder
```
