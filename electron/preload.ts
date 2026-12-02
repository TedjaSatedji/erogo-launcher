import { contextBridge, ipcRenderer } from "electron";

const api = {
  getState: () => ipcRenderer.invoke("state:get"),
  addRoot: () => ipcRenderer.invoke("library:add-root"),
  removeRoot: (root: string) => ipcRenderer.invoke("library:remove-root", root),
  setRootMode: (root: string, mode: "auto" | "flat" | "categorized" | "recursive") =>
    ipcRenderer.invoke("library:set-root-mode", root, mode),
  ignoreFolder: (folderPath: string) => ipcRenderer.invoke("library:ignore-folder", folderPath),
  addSkippedExe: (folderPath: string, parentFolder: string) =>
    ipcRenderer.invoke("library:add-skipped-exe", folderPath, parentFolder),
  rescan: (force?: boolean) => ipcRenderer.invoke("library:rescan", force),
  launch: (id: string) => ipcRenderer.invoke("game:launch", id),
  stop: (id: string) => ipcRenderer.invoke("game:stop", id),
  openFolder: (id: string) => ipcRenderer.invoke("game:open-folder", id),
  pickExe: (id: string) => ipcRenderer.invoke("game:pick-exe", id),
  addManual: () => ipcRenderer.invoke("game:add-manual"),
  setCover: (id: string) => ipcRenderer.invoke("game:set-cover", id),
  setFavorite: (id: string, fav: boolean) => ipcRenderer.invoke("game:set-favorite", id, fav),
  setTitle: (id: string, title: string) => ipcRenderer.invoke("game:set-title", id, title),
  setLocale: (id: string, useLocale: boolean) => ipcRenderer.invoke("game:set-locale", id, useLocale),
  setRecentHidden: (id: string, hide: boolean) => ipcRenderer.invoke("game:set-recent", id, hide),
  setRoutes: (id: string, routes: { name: string; done: boolean }[]) =>
    ipcRenderer.invoke("game:set-routes", id, routes),
  guessRoutes: (id: string) => ipcRenderer.invoke("game:guess-routes", id),
  setCategory: (id: string, name: string) => ipcRenderer.invoke("game:set-category", id, name),
  resetCategory: (id: string) => ipcRenderer.invoke("game:reset-category", id),
  createCategory: (name: string) => ipcRenderer.invoke("category:create", name),
  deleteCategory: (name: string) => ipcRenderer.invoke("category:delete", name),
  setCategoryOrder: (order: string[]) => ipcRenderer.invoke("settings:set-category-order", order),
  setSort: (sortBy: string) => ipcRenderer.invoke("settings:set-sort", sortBy),
  hide: (id: string) => ipcRenderer.invoke("game:hide", id),
  unhide: (id: string) => ipcRenderer.invoke("game:unhide", id),
  setTileSize: (size: number) => ipcRenderer.invoke("settings:set-tile-size", size),
  setDetailWidth: (width: number) => ipcRenderer.invoke("settings:set-detail-width", width),
  setTouchMode: (on: boolean) => ipcRenderer.invoke("settings:set-touch-mode", on),
  setBlur18Plus: (on: boolean) => ipcRenderer.invoke("settings:set-blur-18-plus", on),
  setTheme: (theme: string) => ipcRenderer.invoke("settings:set-theme", theme),
  setBackgroundMode: (mode: "none" | "dynamic" | "static") =>
    ipcRenderer.invoke("settings:set-background-mode", mode),
  setBackgroundBlur: (blur: number) => ipcRenderer.invoke("settings:set-background-blur", blur),
  setBackgroundOpacity: (opacity: number) =>
    ipcRenderer.invoke("settings:set-background-opacity", opacity),
  chooseBackground: () => ipcRenderer.invoke("settings:choose-background"),
  setDiscordRpc: (patch: { enabled?: boolean; clientId?: string; hide18Plus?: boolean }) =>
    ipcRenderer.invoke("settings:set-discord-rpc", patch),
  setAutoDetect: (on: boolean) => ipcRenderer.invoke("settings:set-auto-detect", on),
  setAutoCheckUpdates: (on: boolean) => ipcRenderer.invoke("settings:set-auto-check-updates", on),
  getUpdateStatus: () => ipcRenderer.invoke("updater:status") as Promise<import("./types").UpdateStatus>,
  checkForUpdates: () => ipcRenderer.invoke("updater:check") as Promise<import("./types").UpdateStatus>,
  downloadUpdate: () => ipcRenderer.invoke("updater:download") as Promise<import("./types").UpdateStatus>,
  installUpdate: () => ipcRenderer.invoke("updater:install") as Promise<void>,
  onUpdateStatus: (cb: (status: import("./types").UpdateStatus) => void) => {
    ipcRenderer.on("updater:status", (_e, status) => cb(status));
  },
  getDiscordStatus: () => ipcRenderer.invoke("discord:status"),
  onDiscordStatus: (
    cb: (status: {
      state: "disabled" | "no-client-id" | "disconnected" | "connected";
      gameTitle?: string | null;
    }) => void,
  ) => {
    ipcRenderer.on("discord:status", (_e, status) => cb(status));
  },
  getActiveSessions: () => ipcRenderer.invoke("playtime:get-active"),
  setStatus: (id: string, status: string | null) => ipcRenderer.invoke("game:set-status", id, status),
  setRating: (id: string, rating: number | null) => ipcRenderer.invoke("game:set-rating", id, rating),
  setAgeRating: (id: string, ageRating: string | null) =>
    ipcRenderer.invoke("game:set-age-rating", id, ageRating),
  setNotes: (id: string, notes: string) => ipcRenderer.invoke("game:set-notes", id, notes),
  setMetadata: (
    id: string,
    patch: {
      alttitle?: string | null;
      released?: string | null;
      developer?: string | null;
      lengthMinutes?: number | null;
      tags?: string[];
      description?: string | null;
    } | null,
  ) => ipcRenderer.invoke("game:set-metadata", id, patch),
  setPlaytime: (id: string, seconds: number) => ipcRenderer.invoke("game:set-playtime", id, seconds),
  pickSave: (id: string) => ipcRenderer.invoke("game:pick-save", id),
  openSave: (id: string) => ipcRenderer.invoke("game:open-save", id),
  backupSave: (id: string) => ipcRenderer.invoke("game:backup-save", id),
  exportBackup: () => ipcRenderer.invoke("backup:export"),
  importBackup: () => ipcRenderer.invoke("backup:import"),
  onActiveSessions: (cb: (active: Record<string, number>) => void) => {
    ipcRenderer.on("playtime:active", (_e, active) => cb(active));
  },
  localeStatus: () => ipcRenderer.invoke("locale:status"),
  chooseLocalePath: () => ipcRenderer.invoke("locale:choose-path"),
  fetchMetadata: () => ipcRenderer.invoke("metadata:fetch"),
  applyMetadata: (id: string, match: unknown, newTitle?: string) =>
    ipcRenderer.invoke("metadata:apply", id, match, newTitle),
  fetchOne: (id: string) => ipcRenderer.invoke("metadata:fetch-one", id),
  fetchDetails: (id: string) => ipcRenderer.invoke("metadata:details", id),
  searchVndb: (term: string) => ipcRenderer.invoke("metadata:search", term),
  renamePreview: () => ipcRenderer.invoke("rename:preview"),
  renameApply: (ids: string[]) => ipcRenderer.invoke("rename:apply", ids),
  renameOne: (id: string) => ipcRenderer.invoke("rename:one", id),
  /** Only http(s) is forwarded, so a crafted string cannot launch a local binary. */
  openExternal: (url: string) => ipcRenderer.invoke("shell:open-external", url),
  onLibraryUpdated: (cb: (state: unknown) => void) => {
    ipcRenderer.on("library:updated", (_e, state) => cb(state));
  },
  onMetadataProgress: (cb: (p: { done: number; total: number }) => void) => {
    ipcRenderer.on("metadata:progress", (_e, p) => cb(p));
  },
  onGamesAdded: (cb: (titles: string[]) => void) => {
    ipcRenderer.on("library:added", (_e, titles) => cb(titles));
  },
};

contextBridge.exposeInMainWorld("launcher", api);

export type LauncherApi = typeof api;
