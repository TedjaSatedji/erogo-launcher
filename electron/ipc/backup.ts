import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { dialog, ipcMain } from "electron";
import type { AppContext } from "../context";
import { loadStore } from "../store";

export function registerBackupIpc(ctx: AppContext): void {
  ipcMain.handle("backup:export", async () => {
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Choose folder to save library backup",
      properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const dest = path.join(res.filePaths[0], `Erogo-Backup-${stamp}`);
    const storePath = ctx.getStorePath();
    const dataDir = path.dirname(storePath);
    try {
      await fs.mkdir(dest, { recursive: true });
      await ctx.persist();
      await fs.copyFile(storePath, path.join(dest, "library.json"));
      for (const sub of ["covers", "save-backups"]) {
        const srcSub = path.join(dataDir, sub);
        if (existsSync(srcSub)) {
          await fs.cp(srcSub, path.join(dest, sub), { recursive: true });
        }
      }
      return { ok: true, dest };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle("backup:import", async () => {
    const res = await dialog.showOpenDialog(ctx.getWin()!, {
      title: "Select an Erogo-Backup folder",
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const srcLib = path.join(src, "library.json");
    if (!existsSync(srcLib)) {
      return { ok: false, error: "Selected folder does not contain library.json" };
    }
    const storePath = ctx.getStorePath();
    const dataDir = path.dirname(storePath);
    try {
      await fs.copyFile(srcLib, storePath);
      for (const sub of ["covers", "save-backups"]) {
        const srcSub = path.join(src, sub);
        if (existsSync(srcSub)) {
          await fs.cp(srcSub, path.join(dataDir, sub), { recursive: true });
        }
      }
      const next = await loadStore(storePath);
      ctx.setStore(next);
      return { ok: true, state: { settings: next.settings, games: next.games } };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
}
