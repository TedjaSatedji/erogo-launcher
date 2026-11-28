import { createHash } from "node:crypto";
import path from "node:path";
import { dialog, ipcMain } from "electron";
import type { AppContext } from "../context";
import { scanLibraryCached } from "../scan";
import { hasUserMetadata } from "../store";
import type { Game, RootScanMode } from "../types";

export function registerLibraryIpc(ctx: AppContext): void {
  ipcMain.handle("state:get", () => ctx.statePayload());

  ipcMain.handle("library:add-root", async () => {
    const win = ctx.getWin();
    const res = await dialog.showOpenDialog(win!, {
      title: "Add a library folder",
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const root = res.filePaths[0];
    const store = ctx.getStore();
    if (!store.settings.libraryRoots.includes(root)) {
      store.settings.libraryRoots.push(root);
    }
    await ctx.persist();
    const { added } = await ctx.rescan();
    return { ...ctx.statePayload(), addedCount: added.length, addedRoot: root };
  });

  ipcMain.handle("library:remove-root", async (_e, root: string) => {
    const store = ctx.getStore();
    store.settings.libraryRoots = store.settings.libraryRoots.filter((r) => r !== root);
    if (store.settings.rootModes) delete store.settings.rootModes[root];
    if (store.settings.scanCache) delete store.settings.scanCache.roots[root];
    const archiveRemoved = (dropped: Game[]) => {
      const byId = new Map((store.archivedGames ?? []).map((g) => [g.id, g]));
      for (const g of dropped) {
        if (hasUserMetadata(g)) byId.set(g.id, g);
      }
      store.archivedGames = [...byId.values()];
    };
    if (store.settings.libraryRoots.length === 0) {
      const dropped = store.games.filter((g) => !g.rel.startsWith("Manual/"));
      archiveRemoved(dropped);
      store.games = store.games.filter((g) => g.rel.startsWith("Manual/"));
      store.offlineRoots = [];
      store.skippedFolders = [];
    } else {
      try {
        const result = await scanLibraryCached(
          store.settings.libraryRoots,
          store.settings.scanCache ?? null,
          { rootModes: store.settings.rootModes, ignoredFolders: store.settings.ignoredFolders },
        );
        const still = new Set(result.games.map((g) => g.id));
        const dropped = store.games.filter((g) => !g.rel.startsWith("Manual/") && !still.has(g.id));
        archiveRemoved(dropped);
        store.games = store.games.filter((g) => g.rel.startsWith("Manual/") || still.has(g.id));
        store.settings.scanCache = result.cache;
        store.offlineRoots = result.offlineRoots;
        store.skippedFolders = result.skipped;
      } catch (err) {
        console.error("Cannot list remaining roots:", err);
      }
    }
    await ctx.persist();
    return ctx.statePayload();
  });

  ipcMain.handle("library:set-root-mode", async (_e, root: string, mode: RootScanMode) => {
    const store = ctx.getStore();
    store.settings.rootModes = store.settings.rootModes ?? {};
    store.settings.rootModes[root] = mode;
    await ctx.persist();
    await ctx.rescan(true);
    return ctx.statePayload();
  });

  ipcMain.handle("library:ignore-folder", async (_e, folderPath: string) => {
    const store = ctx.getStore();
    const ignored = store.settings.ignoredFolders ?? [];
    if (!ignored.some((p) => p.toLowerCase() === folderPath.toLowerCase())) {
      ignored.push(folderPath);
    }
    store.settings.ignoredFolders = ignored;
    store.skippedFolders = (store.skippedFolders ?? []).filter(
      (s) => s.path.toLowerCase() !== folderPath.toLowerCase(),
    );
    await ctx.persist();
    return ctx.statePayload();
  });

  ipcMain.handle("library:add-skipped-exe", async (_e, folderPath: string, parentFolder: string) => {
    const win = ctx.getWin();
    const res = await dialog.showOpenDialog(win!, {
      title: "Pick the game executable",
      defaultPath: folderPath,
      properties: ["openFile"],
      filters: [{ name: "Launchables", extensions: ["exe", "lnk", "bat", "cmd", "html", "htm"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const exe = res.filePaths[0];
    const workdir = path.dirname(exe);
    const folder = path.basename(folderPath);
    const id = createHash("sha1").update(`manual:${exe.toLowerCase()}`).digest("hex").slice(0, 12);
    const store = ctx.getStore();
    if (!store.games.some((g) => g.id === id)) {
      store.games.push({
        id,
        title: path.basename(folderPath),
        exe,
        workdir,
        exeSource: "custom",
        parentFolder: parentFolder || "Manual",
        category: parentFolder || "Manual",
        categorySource: "custom",
        folder,
        rel: `Manual/${folder}`,
      });
    }
    store.skippedFolders = (store.skippedFolders ?? []).filter(
      (s) => s.path.toLowerCase() !== folderPath.toLowerCase(),
    );
    await ctx.persist();
    return ctx.statePayload();
  });

  ipcMain.handle("library:rescan", async (_e, force?: boolean) => {
    const { added } = await ctx.rescan(Boolean(force));
    return { added, ...ctx.statePayload() };
  });
}
