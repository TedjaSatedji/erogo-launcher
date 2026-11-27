# Erogo! Launcher

A Windows launcher for large local visual novel / eroge libraries.

Point it at a folder and it turns it into a browsable shelf: covers pulled from
VNDB, playtime tracking, favorites, status, ratings, stats. No account, no
server, no upload — everything stays on your machine.

> **Windows only.** Built and tested on Windows 10/11. Linux/macOS users: see
> [Running from source](#running-from-source), it may work but is untested.

## Screenshots

<!-- Drop 2–3 PNGs in docs/ and point these at them. -->
| Library | Detail |
| --- | --- |
| _add `docs/grid.png`_ | _add `docs/detail.png`_ |
| Stats | Settings |
| _add `docs/stats.png`_ | _add `docs/settings.png`_ |

## Features

- **Scans your folder tree.** One or more roots; each root holds category
  folders, each category holds game folders. Exes are found up to 3 levels deep.
- **Picks the right exe.** Junk is filtered out — crash handlers, uninstallers,
  `Config.exe`, `patch.exe`, Unity/redist shims, Japanese `設定` helpers — and
  the real game is chosen by name similarity, depth and file size.
- **Launches correctly.** Games start with their own folder as the working
  directory, which most VN engines need for assets and saves.
- **Covers + metadata from VNDB.** Search by folder name, match, pull cover,
  title, developer, release date, score, playtime estimate, tags, description.
  Covers are downloaded locally, so the shelf works offline. A backfill pass
  fills in details later without blocking the UI.
- **Playtime tracking.** Per game, surviving rescans. Plus launch counts.
- **Organise.** Favorites, status (unplayed / playing / completed / on hold /
  dropped), personal rating, notes, custom categories, drag to recategorise,
  hide without deleting.
- **Japanese launch support.** Uses Locale Emulator when installed, so games
  that refuse to run outside a JP locale just work.
- **Stats view.** Total playtime, most played, most launched, by category,
  hidden list.
- **15 themes** and an optional background image with blur/opacity.
- **Backup / restore** of the whole library file.
- **A lot of UI for a launcher.** Grid, detail panel, stats, settings.

## Install

Grab the latest `Erogo! Launcher Setup x.y.z.exe` from
[Releases](../../releases/latest) and run it. One-click portable `.exe` is
also attached if you'd rather not install.

The installer is **unsigned**, so Windows SmartScreen will say "Windows
protected your PC". Click **More info → Run anyway**. If you don't trust a
random download — fair, you shouldn't — read the source and build it yourself,
it's a couple of minutes.

## Running from source

```bash
npm install
npm run dev      # Vite dev server + Electron, hot reload
```

```bash
npm run build    # bundle renderer + compile electron/
npm start        # build, then run
npm run package  # build + NSIS installer into release/
```

Requires Node 18+ (developed on Node 22).

## How it finds your games

Given a root like `D:\Games`:

```
D:\Games
  HQs\                 <- category (or a game, if it has an exe directly)
    Some VN\
      Some VN.exe      <- the game
    Another One\
      data\
        AnotherOne.exe <- found at depth 2
```

- Anything with an `.exe` within 3 levels is a candidate game.
- Unambiguous junk is dropped before scoring (`unins000`, `UnityCrashHandler64`,
  `dxwebsetup`, `vcredist_x86`, `エンジン設定`, `*patch*`, checksum tools, ...).
- The winner is scored on name similarity to the folder, how shallow it sits,
  and file size, with a preference for the 64-bit build over `-32`.
- If the guess is wrong, you can pick the exe for that game by hand and it
  sticks across rescans.
- Folders you never want to see can be ignored; folders with no game in them
  are listed in Settings so you can see what was skipped and why.

## Your data

Everything lives in `%APPDATA%\eroge-launcher\`:

| File | What |
| --- | --- |
| `library.json` | roots, settings, per-game metadata (titles, VNDB ids, playtime, status, notes) |
| `covers\` | downloaded cover images, named by game id |

Delete `library.json` and you just lose metadata, not games — a rescan rebuilds
the list. Titles, covers, favorites, playcounts and playtime survive rescans,
including folder renames.

**Back this folder up** before wiping a drive. Settings → Backup & Restore
exports it as one file.

## Network

The only outbound traffic is to `https://api.vndb.org` when you ask it to fetch
metadata or covers. Covers are saved to disk rather than hotlinked. Nothing else
phones home; there is no telemetry, no updater, no analytics.

Metadata and cover images © VNDB contributors, available under
[VNDB's terms](https://vndb.org/d17). Please be considerate with the API.

## Tests

```bash
npm test
```

82 assertions over the parts that are easy to get wrong: the exe-picking
heuristic (JP config tools, `patch.exe`, `-32` duplicates, fullwidth titles),
metadata surviving folder renames, scan-cache merges, Locale Emulator profile
parsing, playtime flushing, cover download validation. Tests run against the
compiled output, so what's verified is what ships.

## Contributing

Bug reports with the folder structure that confused the scanner are the most
useful thing you can send. PRs welcome, keep them small.

## License

MIT — see [LICENSE](LICENSE).

This is a front-end for files you already own. It doesn't download, patch or
distribute anything.
