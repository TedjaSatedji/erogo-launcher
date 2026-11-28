# Erogo! Launcher

[![CI](https://github.com/TedjaSatedji/erogo-launcher/actions/workflows/ci.yml/badge.svg)](https://github.com/TedjaSatedji/erogo-launcher/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/TedjaSatedji/erogo-launcher?include_prereleases&label=release)](https://github.com/TedjaSatedji/erogo-launcher/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6.svg)

A Windows desktop launcher for large local visual novel / eroge libraries.

Point it at one or more folders and it turns them into a browsable shelf: covers pulled from [VNDB](https://vndb.org/), playtime tracking, route checklists, favorites, status, ratings, and stats. No account, no server, no upload — everything stays on your machine.

> **Windows only.** Built and tested on Windows 10/11. Linux/macOS users: see [Running from source](#running-from-source) — it may work, but is untested.

## Screenshot

![Erogo! Launcher](docs/screenshot.png)

## Features

- **Fast folder scanning.** Supports multiple library roots with per-root layout modes (categorised, flat, or recursive) and an mtime scan cache so rescans stay fast.
- **Smart `.exe` selection.** Filters out junk (`unins000`, `UnityCrashHandler64`, `Config.exe`, `patch.exe`, redist shims, Japanese `設定` helpers) and scores the real game by folder-name similarity, depth, 64-bit preference, and file size. Manual exe overrides stick across rescans.
- **Correct working directory.** Launches games with their own folder as the working directory, which most VN engines expect for assets and saves.
- **VNDB integration & offline covers.** Match and pull covers, titles, developers, release dates, scores, playtime estimates, age-rating badges, tags, screenshots (with lightbox), related titles, and cast/routes. Covers are cached locally so the shelf works offline, with a batch metadata review modal and a safe folder-rename planner.
- **Playtime & launch tracking.** Tracks per-game playtime and launch counts across rescans, including games launched through Locale Emulator.
- **Organise your shelf.** Favorites, status (`unplayed` / `playing` / `completed` / `on hold` / `dropped`), personal ratings, notes, route checklists, custom categories with drag-and-drop reordering, and hiding without deleting.
- **Japanese launch support.** Integrates with Locale Emulator when installed so games requiring a JP locale launch cleanly.
- **Themes & navigation.** 15 color themes, dynamic or static blurred backgrounds, keyboard and gamepad grid navigation, touch-friendly mode, stats view, and single-file backup/restore.

## Install

Download the latest `Erogo! Launcher Setup x.y.z.exe` (or the one-click portable `.exe`) from [Releases](https://github.com/TedjaSatedji/erogo-launcher/releases/latest) and run it.

The installer is **unsigned**, so Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** — or read the source and build it yourself in a couple of minutes.

## Running from source

Requires **Node.js 18+** (developed and tested on Node 22).

```bash
npm install
npm run dev      # Vite dev server + Electron with hot reload
```

```bash
npm run typecheck # TypeScript check for renderer and Electron main
npm run build     # Bundle renderer + compile electron/
npm start         # Build, then launch Electron
npm run package   # Build + package Windows NSIS & portable executables into release/
```

## How it finds your games

Given a root like `D:\Games`:

```text
D:\Games
  HQs\                 <- category (or a game, if it has an exe directly)
    Some VN\
      Some VN.exe      <- the game
    Another One\
      data\
        AnotherOne.exe <- found inside nested subfolders
```

- Anything with an `.exe` within 3 levels (or arbitrary depth in recursive mode) is a candidate game.
- Unambiguous junk is dropped before scoring (`unins000`, `UnityCrashHandler64`, `dxwebsetup`, `vcredist_x86`, `エンジン設定`, `*patch*`, checksum tools, etc.).
- The winner is scored on name similarity to the folder, how shallow it sits, and file size, preferring 64-bit builds over `-32`.
- If the guess is wrong, you can pick the `.exe` for that game by hand and it persists across rescans.
- Folders you never want to see can be ignored; skipped folders are listed in Settings with the reason they were skipped.

## Your data

Everything lives in `%APPDATA%\eroge-launcher\`:

| File | Contents |
| --- | --- |
| `library.json` | Roots, settings, per-game metadata (titles, VNDB IDs, playtime, status, routes, notes) |
| `covers\` | Downloaded cover images, named by game ID |

Deleting `library.json` only removes metadata, not your games — a rescan rebuilds the list. Titles, covers, favorites, launch counts, and playtime survive rescans and folder renames.

Use **Settings → System → Backup & Restore** to export your library before wiping or moving drives.

## Network

The only outbound traffic is to `https://api.vndb.org` when you fetch metadata, screenshots, or covers. Covers are saved to disk rather than hotlinked. There is no telemetry, no updater, and no analytics.

Metadata and cover images © VNDB contributors, available under [VNDB's terms](https://vndb.org/d17). Please be considerate with the API.

## Tests

```bash
npm test
```

Runs **87 tests** across 12 suites (`tests/*.test.mjs`) against the compiled output in `dist-electron/`, covering the `.exe` picker heuristic, VNDB matching/filtering, folder renaming, scan-cache merging, Locale Emulator profile parsing, playtime polling, route extraction, and cover handling.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [ARCHITECTURE.md](ARCHITECTURE.md). Bug reports with the folder structure that confused the scanner are especially helpful.

## License

[MIT](LICENSE) — this is a front-end for files you already own. It does not download, patch, or distribute any games.
