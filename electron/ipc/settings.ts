import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { dialog, ipcMain, shell } from "electron";
import type { AppContext } from "../context";
import { COVER_EXTS } from "../covers";
import { findLocaleEmulator, findPortableLocaleEmulator } from "../locale";

export function registerSettingsIpc(ctx: AppContext): void {
  ipcMain.handle("settings:set-tile-size", async (_e, size: number) => {
    const clamped = Math.min(320, Math.max(110, Math.round(size)));
    ctx.getStore().settings.tileSize = clamped;
    await ctx.persist();
    return clamped;
  });

  ipcMain.handle("settings:set-detail-width", async (_e, width: number) => {
    const clamped = Math.min(560, Math.max(300, Math.round(width)));
    ctx.getStore().settings.detailWidth = clamped;
    await ctx.persist();
    return clamped;
  });

  ipcMain.handle("settings:set-touch-mode", async (_e, on: boolean) => {
    const store = ctx.getStore();
    store.settings.touchMode = Boolean(on);
    await ctx.persist();
    return store.settings.touchMode;
  });

  ipcMain.handle("settings:set-blur-18-plus", async (_e, on: boolean) => {
    const store = ctx.getStore();
    store.settings.blur18Plus = Boolean(on);
    await ctx.persist();
    return store.settings.blur18Plus;
  });

  ipcMain.handle("settings:set-theme", async (_e, theme: string) => {
    const store = ctx.getStore();
    store.settings.theme = typeof theme === "string" && theme.trim() ? theme.trim() : "rose";
    await ctx.persist();
    return store.settings.theme;
  });

  ipcMain.handle("settings:set-background-mode", async (_e, mode: string) => {
    const store = ctx.getStore();
    if (mode === "none" || mode === "dynamic" || mode === "static") {
      store.settings.backgroundMode = mode;
      await ctx.persist();
    }
    return store.settings.backgroundMode ?? "none";
  });

  ipcMain.handle("settings:set-background-blur", async (_e, blur: number) => {
    const clamped = Math.min(40, Math.max(0, Math.round(blur)));
    ctx.getStore().settings.backgroundBlur = clamped;
    await ctx.persist();
    return clamped;
  });

  ipcMain.handle("settings:set-background-opacity", async (_e, opacity: number) => {
    const clamped = Math.min(85, Math.max(10, Math.round(opacity)));
    ctx.getStore().settings.backgroundOpacity = clamped;
    await ctx.persist();
    return clamped;
  });

  ipcMain.handle("settings:choose-background", async () => {
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Choose background image",
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const ext = path.extname(src).toLowerCase() || ".png";
    const bgDir = path.dirname(ctx.getStorePath());
    for (const oldExt of COVER_EXTS) {
      await fs.rm(path.join(bgDir, `background${oldExt}`), { force: true });
    }
    await fs.copyFile(src, path.join(bgDir, `background${ext}`));
    const store = ctx.getStore();
    store.settings.backgroundImage = `app-bg://custom?t=${Date.now()}`;
    store.settings.backgroundMode = "static";
    await ctx.persist();
    return { settings: store.settings };
  });

  ipcMain.handle("settings:set-category-order", async (_e, order: string[]) => {
    const store = ctx.getStore();
    if (!Array.isArray(order)) return store.settings.categoryOrder ?? [];
    store.settings.categoryOrder = order.filter((c) => typeof c === "string" && c.trim());
    await ctx.persist();
    return store.settings.categoryOrder;
  });

  ipcMain.handle("settings:set-sort", async (_e, sortBy: string) => {
    const store = ctx.getStore();
    store.settings.sortBy = typeof sortBy === "string" ? sortBy : "title";
    await ctx.persist();
    return store.settings.sortBy;
  });

  ipcMain.handle("category:create", async (_e, name: string) => {
    const clean = name.trim();
    if (!clean) return { ok: false, error: "Name is empty" };
    const store = ctx.getStore();
    const list = store.settings.extraCategories ?? [];
    if (!list.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      store.settings.extraCategories = [...list, clean];
      await ctx.persist();
    }
    return { ok: true, settings: store.settings };
  });

  ipcMain.handle("category:delete", async (_e, name: string) => {
    const store = ctx.getStore();
    store.settings.extraCategories = (store.settings.extraCategories ?? []).filter((c) => c !== name);
    await ctx.persist();
    return { settings: store.settings };
  });

  ipcMain.handle("locale:status", async () => {
    const store = ctx.getStore();
    let leProc = findLocaleEmulator(store.settings.localeEmulatorPath);
    if (!leProc) {
      const drives = ["C:", "D:", "E:", "F:"].filter((d) => existsSync(d + "\\"));
      leProc = await findPortableLocaleEmulator([process.env.USERPROFILE ?? "", ...drives]);
      if (leProc) {
        store.settings.localeEmulatorPath = leProc;
        await ctx.persist();
      }
    }
    return { available: Boolean(leProc), path: leProc };
  });

  ipcMain.handle("locale:choose-path", async () => {
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Select LEProc.exe",
      properties: ["openFile"],
      filters: [{ name: "LEProc", extensions: ["exe"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    ctx.getStore().settings.localeEmulatorPath = res.filePaths[0];
    await ctx.persist();
    return { available: true, path: res.filePaths[0] };
  });

  ipcMain.handle("shell:open-external", async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle("discord:status", () => ctx.getDiscordStatus());

  ipcMain.handle("settings:set-auto-detect", async (_e, on: boolean) => {
    const store = ctx.getStore();
    store.settings.autoDetectRunningGames = Boolean(on);
    await ctx.persist();
    ctx.syncAutoDetect();
    return store.settings.autoDetectRunningGames;
  });

  ipcMain.handle("settings:set-auto-check-updates", async (_e, on: boolean) => {
    const store = ctx.getStore();
    store.settings.autoCheckUpdates = Boolean(on);
    await ctx.persist();
    return store.settings.autoCheckUpdates;
  });

  ipcMain.handle(
    "settings:set-discord-rpc",
    async (
      _e,
      patch: { enabled?: boolean; clientId?: string; hide18Plus?: boolean },
    ) => {
      const store = ctx.getStore();
      if (patch && typeof patch === "object") {
        if (typeof patch.enabled === "boolean") {
          store.settings.discordRpcEnabled = patch.enabled;
        }
        if (typeof patch.clientId === "string") {
          store.settings.discordRpcClientId = patch.clientId.trim().slice(0, 32);
        }
        if (typeof patch.hide18Plus === "boolean") {
          store.settings.discordRpcHide18Plus = patch.hide18Plus;
        }
        await ctx.persist();
        ctx.syncDiscordRpc();
      }
      return { settings: store.settings, status: ctx.getDiscordStatus() };
    },
  );
}
