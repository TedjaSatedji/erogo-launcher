import { ipcMain } from "electron";
import type { AppContext } from "../context";

export function registerUpdaterIpc(ctx: AppContext): void {
  ipcMain.handle("updater:status", () => ctx.getUpdateStatus());
  ipcMain.handle("updater:check", () => ctx.checkForUpdates(true));
  ipcMain.handle("updater:download", () => ctx.downloadUpdate());
  ipcMain.handle("updater:install", () => ctx.installUpdate());
}
