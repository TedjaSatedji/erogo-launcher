# Contributing to Erogo! Launcher

Thanks for considering contributing!

## Prerequisites

- **Windows 10 / 11** (primary target platform)
- **Node.js 22+** (Node 18+ works, CI runs on Node 22)
- **npm**

## Local Setup

```bash
git clone https://github.com/TedjaSatedji/erogo-launcher.git
cd eroge-launcher
npm install
npm run dev
```

## Verification

Before opening a pull request, make sure all checks pass:

```bash
npm run typecheck
npm run build
npm test
```

> Note: `npm test` runs against the compiled files in `dist-electron/`, so always run `npm run build` after editing files in `electron/` before running `npm test`.

## Project Overview

See [ARCHITECTURE.md](ARCHITECTURE.md) for the directory map, IPC module layout, and key design decisions.

## Reporting Scanner / Exe-Picker Issues

If Erogo! Launcher picked the wrong `.exe` or skipped a game folder, please open a [Bug Report](https://github.com/TedjaSatedji/erogo-launcher/issues/new?template=bug_report.yml) and include an anonymized directory tree showing the root, category, game folder, and `.exe` names.
