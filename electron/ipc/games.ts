import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { dialog, ipcMain, shell } from "electron";
import type { AppContext } from "../context";
import { findJapaneseProfile, findLocaleEmulator, launchWithLocale } from "../locale";
import { sanitizePlaytimeSeconds } from "../playtime";
import { sanitizeFolderName } from "../rename";
import type { AgeRating, Game } from "../types";
import { fetchRoutes } from "../vndb";

export function registerGamesIpc(ctx: AppContext): void {
  const findGame = (id: string) => ctx.getStore().games.find((g) => g.id === id);

  ipcMain.handle("playtime:get-active", () => ctx.playtime.activeSessions());

  ipcMain.handle("game:stop", (_e, id: string) => ctx.playtime.stop(id));

  ipcMain.handle("game:launch", async (_e, id: string) => {
    const game = findGame(id);
    if (!game) return { ok: false, error: "Game not found" };
    try {
      await fs.access(game.exe);
    } catch {
      return { ok: false, error: `Missing exe: ${game.exe}` };
    }

    if (game.useLocale) {
      const leProc = findLocaleEmulator(ctx.getStore().settings.localeEmulatorPath);
      if (!leProc) {
        return {
          ok: false,
          error: "Locale Emulator not found. Set its path in Settings.",
        };
      }
      const profile = await findJapaneseProfile(leProc);
      if (!profile) {
        return {
          ok: false,
          error: "No Japanese profile found in LEConfig.xml. Open Locale Emulator once and create one.",
        };
      }
      const res = launchWithLocale(leProc, game.exe, game.workdir, profile.guid);
      if (!res.ok) return { ok: false, error: res.error };
      ctx.playtime.track(game.id, game.exe);
    } else if (/\.(lnk|html?)$/i.test(game.exe)) {
      const err = await shell.openPath(game.exe);
      if (err) return { ok: false, error: err };
    } else if (/\.(bat|cmd)$/i.test(game.exe)) {
      const child = spawn(game.exe, [], {
        cwd: game.workdir,
        detached: true,
        stdio: "ignore",
        shell: true,
      });
      child.unref();
      ctx.playtime.track(game.id, game.exe, child);
    } else {
      const child = spawn(game.exe, [], {
        cwd: game.workdir,
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      ctx.playtime.track(game.id, game.exe, child);
    }

    game.lastPlayed = Date.now();
    game.playCount = (game.playCount ?? 0) + 1;
    await ctx.persist();
    return { ok: true };
  });

  ipcMain.handle("game:set-locale", async (_e, id: string, useLocale: boolean) => {
    const game = findGame(id);
    if (game) {
      game.useLocale = useLocale;
      await ctx.persist();
    }
    return game?.useLocale ?? false;
  });

  ipcMain.handle("game:set-status", async (_e, id: string, status: string | null) => {
    const game = findGame(id);
    if (!game) return null;
    const valid =
      status === "playing" || status === "completed" || status === "on_hold" || status === "dropped";
    game.status = valid ? status : null;
    await ctx.persist();
    return game.status;
  });

  ipcMain.handle("game:set-rating", async (_e, id: string, rating: number | null) => {
    const game = findGame(id);
    if (!game) return null;
    game.personalRating =
      typeof rating === "number" && rating >= 1 && rating <= 10 ? Math.round(rating) : null;
    await ctx.persist();
    return game.personalRating;
  });

  ipcMain.handle("game:set-age-rating", async (_e, id: string, ageRating: string | null) => {
    const game = findGame(id);
    if (!game) return null;
    const valid =
      ageRating === "all" ||
      ageRating === "12+" ||
      ageRating === "15+" ||
      ageRating === "17+" ||
      ageRating === "18+";
    game.ageRating = valid ? (ageRating as AgeRating) : null;
    await ctx.persist();
    return game.ageRating;
  });

  ipcMain.handle("game:set-notes", async (_e, id: string, notes: string) => {
    const game = findGame(id);
    if (!game) return "";
    game.notes = typeof notes === "string" ? notes : "";
    await ctx.persist();
    return game.notes;
  });

  ipcMain.handle(
    "game:set-metadata",
    async (
      _e,
      id: string,
      patch: {
        alttitle?: string | null;
        released?: string | null;
        developer?: string | null;
        lengthMinutes?: number | null;
        tags?: string[];
        description?: string | null;
      } | null,
    ) => {
      const game = findGame(id);
      if (!game) return null;
      if (patch === null) {
        if (!game.vndbId) game.vndb = null;
        await ctx.persist();
        return game.vndb ?? null;
      }
      const cleanStr = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      const len =
        typeof patch.lengthMinutes === "number" &&
        Number.isFinite(patch.lengthMinutes) &&
        patch.lengthMinutes > 0
          ? Math.round(patch.lengthMinutes)
          : null;
      const tags = Array.isArray(patch.tags)
        ? patch.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 30)
        : [];
      const prev = game.vndb;
      game.vndb = {
        title: prev?.title || game.title,
        alttitle: cleanStr(patch.alttitle),
        coverUrl: prev?.coverUrl ?? null,
        released: cleanStr(patch.released),
        developer: cleanStr(patch.developer),
        rating: prev?.rating ?? null,
        votecount: prev?.votecount ?? null,
        lengthMinutes: len,
        description: cleanStr(patch.description),
        tags,
        ageRating: prev?.ageRating ?? null,
        imageSexual: prev?.imageSexual ?? null,
        relations: prev?.relations,
        screenshots: prev?.screenshots,
      };
      await ctx.persist();
      return game.vndb;
    },
  );

  ipcMain.handle("game:set-playtime", async (_e, id: string, seconds: number) => {
    const game = findGame(id);
    if (!game) return null;
    const clean = sanitizePlaytimeSeconds(seconds);
    if (clean === null) return game.playtimeSeconds ?? 0;
    game.playtimeSeconds = clean;
    await ctx.persist();
    return game.playtimeSeconds;
  });

  ipcMain.handle("game:pick-save", async (_e, id: string) => {
    const game = findGame(id);
    if (!game) return null;
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: `Select save folder for ${game.title}`,
      defaultPath: game.savePath && existsSync(game.savePath) ? game.savePath : game.workdir,
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    game.savePath = res.filePaths[0];
    await ctx.persist();
    return game.savePath;
  });

  ipcMain.handle("game:open-save", async (_e, id: string) => {
    const game = findGame(id);
    if (!game?.savePath || !existsSync(game.savePath)) return { ok: false, error: "Save folder not found" };
    const err = await shell.openPath(game.savePath);
    return err ? { ok: false, error: err } : { ok: true };
  });

  ipcMain.handle("game:backup-save", async (_e, id: string) => {
    const game = findGame(id);
    if (!game?.savePath || !existsSync(game.savePath)) return { ok: false, error: "Save folder not found" };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const safeName = sanitizeFolderName(game.title) || game.id;
    const dest = path.join(path.dirname(ctx.getStorePath()), "save-backups", `${safeName}-${stamp}`);
    try {
      await fs.cp(game.savePath, dest, { recursive: true });
      return { ok: true, dest };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle("game:set-category", async (_e, id: string, name: string) => {
    const game = findGame(id);
    const clean = name.trim();
    if (game && clean) {
      game.category = clean;
      game.categorySource = "custom";
      await ctx.persist();
    }
    return { games: ctx.getStore().games };
  });

  ipcMain.handle("game:reset-category", async (_e, id: string) => {
    const game = findGame(id);
    if (game) {
      game.category = game.parentFolder;
      game.categorySource = "folder";
      await ctx.persist();
    }
    return { games: ctx.getStore().games };
  });

  ipcMain.handle("game:set-recent", async (_e, id: string, hide: boolean) => {
    const game = findGame(id);
    if (game) {
      game.hideFromRecent = Boolean(hide);
      await ctx.persist();
    }
    return { games: ctx.getStore().games };
  });

  ipcMain.handle(
    "game:set-routes",
    async (_e, id: string, routes: { name: string; done: boolean }[]) => {
      const game = findGame(id);
      const clean = (Array.isArray(routes) ? routes : [])
        .filter((r) => r && typeof r.name === "string" && r.name.trim())
        .map((r) => ({ name: r.name.trim().slice(0, 60), done: Boolean(r.done) }));
      if (game) {
        game.routes = clean;
        await ctx.persist();
      }
      return { games: ctx.getStore().games };
    },
  );

  ipcMain.handle("game:guess-routes", async (_e, id: string) => {
    const game = findGame(id);
    if (!game?.vndbId) return { games: ctx.getStore().games, found: 0 };
    const found = await fetchRoutes(game.vndbId);
    const have = new Set((game.routes ?? []).map((r) => r.name.toLowerCase()));
    const fresh = found.filter((name) => !have.has(name.toLowerCase()));
    game.routes = [...(game.routes ?? []), ...fresh.map((name) => ({ name, done: false }))];
    await ctx.persist();
    return { games: ctx.getStore().games, found: fresh.length };
  });

  ipcMain.handle("game:hide", async (_e, id: string) => {
    const game = findGame(id);
    if (game) {
      game.hidden = true;
      await ctx.persist();
    }
    return { games: ctx.getStore().games };
  });

  ipcMain.handle("game:unhide", async (_e, id: string) => {
    const game = findGame(id);
    if (game) {
      game.hidden = false;
      await ctx.persist();
    }
    return { games: ctx.getStore().games };
  });

  ipcMain.handle("game:open-folder", async (_e, id: string) => {
    const game = findGame(id);
    if (game) await shell.openPath(game.workdir);
  });

  ipcMain.handle("game:add-manual", async () => {
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Pick a game executable",
      properties: ["openFile"],
      filters: [{ name: "Launchables", extensions: ["exe", "lnk", "bat", "cmd", "html", "htm"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;

    const exe = res.filePaths[0];
    const workdir = path.dirname(exe);
    const folder = path.basename(workdir);
    const id = createHash("sha1").update(`manual:${exe.toLowerCase()}`).digest("hex").slice(0, 12);

    const store = ctx.getStore();
    if (store.games.some((g) => g.id === id)) return { added: false, games: store.games };

    const game: Game = {
      id,
      title: path.basename(exe, path.extname(exe)),
      exe,
      workdir,
      parentFolder: "Manual",
      category: "Manual",
      categorySource: "custom",
      folder,
      rel: `Manual/${folder}`,
    };
    store.games.push(game);
    await ctx.persist();
    return { added: true, games: store.games };
  });

  ipcMain.handle("game:pick-exe", async (_e, id: string) => {
    const game = findGame(id);
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Pick the game exe",
      defaultPath: game?.workdir,
      properties: ["openFile"],
      filters: [{ name: "Launchables", extensions: ["exe", "lnk", "bat", "cmd", "html", "htm"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const chosen = res.filePaths[0];
    if (game) {
      game.exe = chosen;
      game.workdir = path.dirname(chosen);
      game.exeSource = "custom";
      await ctx.persist();
    }
    return { exe: chosen };
  });

  ipcMain.handle("game:set-cover", async (_e, id: string) => {
    const game = findGame(id);
    if (!game) return null;
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Pick cover image",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const coversDir = ctx.getCoversDir();
    await fs.mkdir(coversDir, { recursive: true });
    const src = res.filePaths[0];
    const dest = path.join(coversDir, `${game.id}${path.extname(src).toLowerCase()}`);
    await fs.copyFile(src, dest);
    game.cover = `game-cover://${game.id}`;
    await ctx.persist();
    return { cover: game.cover };
  });

  ipcMain.handle("game:set-favorite", async (_e, id: string, favorite: boolean) => {
    const game = findGame(id);
    if (game) {
      game.favorite = favorite;
      await ctx.persist();
    }
    return game?.favorite ?? false;
  });

  ipcMain.handle("game:set-title", async (_e, id: string, title: string) => {
    const game = findGame(id);
    if (game && title.trim()) {
      game.title = title.trim();
      await ctx.persist();
    }
    return game?.title ?? null;
  });
}
