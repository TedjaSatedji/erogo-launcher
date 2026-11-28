import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { ipcMain } from "electron";
import { findGameDir, storeVndb, type AppContext } from "../context";
import { moveCover, saveCover } from "../covers";
import { planRename, sanitizeFolderName } from "../rename";
import { stableId } from "../scan";
import type { RenamePlan, VndbMatch } from "../types";
import { CONFIDENT, fetchAgeRating, lookupById, lookupGame, searchVndb } from "../vndb";

export function registerMetadataIpc(ctx: AppContext): void {
  ipcMain.handle("metadata:fetch", async () => {
    const store = ctx.getStore();
    const win = ctx.getWin();
    const results: { id: string; title: string; matched: VndbMatch | null }[] = [];
    const coversDir = ctx.getCoversDir();
    await fs.mkdir(coversDir, { recursive: true });

    const pending = store.games.filter((g) => !g.vndbId);
    let done = 0;
    win?.webContents.send("metadata:progress", { done: 0, total: pending.length });

    for (const game of pending) {
      const match = await lookupGame(game.folder);
      const confident = match && match.score >= CONFIDENT;
      if (confident) {
        storeVndb(game, match);
        if (match.coverUrl && (await saveCover(coversDir, game.id, match.coverUrl))) {
          game.cover = `game-cover://${game.id}?t=${Date.now()}`;
        }
      }
      results.push({ id: game.id, title: game.title, matched: match });
      done++;
      win?.webContents.send("metadata:progress", { done, total: pending.length });
      if (confident && game.cover) {
        win?.webContents.send("library:updated", { settings: store.settings, games: store.games });
      }
      await new Promise((r) => setTimeout(r, 320));
    }

    await ctx.persist();
    return { games: store.games, results };
  });

  ipcMain.handle(
    "metadata:apply",
    async (_e, gameId: string, match: VndbMatch, newTitle?: string) => {
      const store = ctx.getStore();
      const game = store.games.find((g) => g.id === gameId);
      if (!game) return { games: store.games, results: [] };
      const enriched =
        match.ageRating == null && match.id
          ? { ...match, ageRating: await fetchAgeRating(match.id) }
          : match;
      storeVndb(game, enriched);
      if (newTitle?.trim()) game.title = newTitle.trim();
      if (match.coverUrl) {
        const coversDir = ctx.getCoversDir();
        await fs.mkdir(coversDir, { recursive: true });
        await saveCover(coversDir, game.id, match.coverUrl);
        game.cover = `game-cover://${game.id}?t=${Date.now()}`;
      }
      await ctx.persist();
      return { games: store.games, results: [] };
    },
  );

  ipcMain.handle("metadata:fetch-one", async (_e, gameId: string) => {
    const store = ctx.getStore();
    const game = store.games.find((g) => g.id === gameId);
    if (!game) return { game: null, match: null };
    const match = await lookupGame(game.folder);
    if (match && match.score >= CONFIDENT) {
      const coversDir = ctx.getCoversDir();
      await fs.mkdir(coversDir, { recursive: true });
      storeVndb(game, match);
      if (match.coverUrl && (await saveCover(coversDir, game.id, match.coverUrl))) {
        game.cover = `game-cover://${game.id}?t=${Date.now()}`;
      }
      await ctx.persist();
    }
    return { game, match };
  });

  ipcMain.handle("metadata:details", async (_e, gameId: string) => {
    const store = ctx.getStore();
    const game = store.games.find((g) => g.id === gameId);
    if (!game?.vndbId) return { game: game ?? null };
    const match = await lookupById(game.vndbId);
    if (match) {
      storeVndb(game, match);
      await ctx.persist();
    }
    return { game };
  });

  ipcMain.handle("metadata:search", async (_e, term: string) => searchVndb(term));

  ipcMain.handle("rename:preview", () => {
    const store = ctx.getStore();
    const plans: RenamePlan[] = [];
    for (const game of store.games) {
      if (!game.vndbId) continue;
      const siblings = store.games
        .filter((g) => g.parentFolder === game.parentFolder && g.id !== game.id)
        .map((g) => g.folder.toLowerCase());
      const plan = planRename(game.id, game.folder, game.title, new Set(siblings));
      if (plan) plans.push(plan);
    }
    return plans;
  });

  ipcMain.handle("rename:apply", async (_e, gameIds: string[]) => {
    const store = ctx.getStore();
    let renamed = 0;
    const failures: { id: string; error: string }[] = [];
    for (const id of gameIds) {
      const game = store.games.find((g) => g.id === id);
      if (!game) continue;
      const dest = sanitizeFolderName(game.title);
      if (!dest || dest === game.folder) continue;

      const currentDir = findGameDir(game);
      if (!currentDir) {
        failures.push({ id, error: "Could not locate the game folder" });
        continue;
      }
      const targetDir = path.join(path.dirname(currentDir), dest);
      if (existsSync(targetDir)) {
        failures.push({ id, error: `"${dest}" already exists` });
        continue;
      }

      try {
        await fs.rename(currentDir, targetDir);
      } catch (err) {
        failures.push({ id, error: (err as Error).message });
        continue;
      }

      const relExe = path.relative(currentDir, game.exe);
      game.folder = dest;
      game.rel = `${game.parentFolder}/${dest}`;
      game.id = await stableId(game.rel.toLowerCase());
      game.exe = path.join(targetDir, relExe);
      game.workdir = path.dirname(game.exe);
      await moveCover(ctx.getCoversDir(), id, game.id);
      renamed++;
    }

    await ctx.persist();
    await ctx.rescan();
    return { renamed, failures, games: store.games };
  });

  ipcMain.handle("rename:one", async (_e, id: string) => {
    const store = ctx.getStore();
    const game = store.games.find((g) => g.id === id);
    if (!game) return { ok: false, error: "Game not found" };

    const dest = sanitizeFolderName(game.title);
    if (!dest) return { ok: false, error: "Title is empty after cleaning" };
    if (dest === game.folder) return { ok: false, error: "Folder already matches the title" };

    const currentDir = findGameDir(game);
    if (!currentDir) return { ok: false, error: "Could not locate the game folder" };

    const targetDir = path.join(path.dirname(currentDir), dest);
    if (existsSync(targetDir)) return { ok: false, error: `"${dest}" already exists` };

    try {
      await fs.rename(currentDir, targetDir);
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }

    const relExe = path.relative(currentDir, game.exe);
    game.folder = dest;
    game.rel = `${game.parentFolder}/${dest}`;
    game.id = await stableId(game.rel.toLowerCase());
    game.exe = path.join(targetDir, relExe);
    game.workdir = path.dirname(game.exe);
    await moveCover(ctx.getCoversDir(), id, game.id);

    await ctx.persist();
    await ctx.rescan();
    return { ok: true, renamedTo: dest, games: store.games };
  });
}
