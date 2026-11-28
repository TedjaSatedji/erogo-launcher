import { promises as fs } from "node:fs";
import path from "node:path";
import { nativeImage, protocol } from "electron";
import type { AppContext } from "./context";
import { COVER_EXTS, THUMB_WIDTH, idFrom, mimeFor, pickCover } from "./covers";

/**
 * Registers custom protocols:
 * - `app://` serves the built Vite UI over a real origin so ES modules work.
 * - `game-cover://` serves full-resolution covers for the detail panel.
 * - `game-thumb://` serves cached JPEG thumbnails for the library grid.
 * - `app-bg://` serves the user-selected static background image.
 */
export function registerProtocol(ctx: AppContext): void {
  protocol.handle("app", async (request) => {
    const url = new URL(request.url);
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const distDir = path.join(__dirname, "../dist");
    const filePath = path.normalize(path.join(distDir, rel));
    if (!filePath.startsWith(distDir)) return new Response("Forbidden", { status: 403 });

    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const types: Record<string, string> = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
      };
      return new Response(new Uint8Array(data), {
        headers: { "content-type": types[ext] ?? "application/octet-stream" },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  protocol.handle("game-cover", async (request) => {
    const picked = await pickCover(ctx.getCoversDir(), idFrom(request.url));
    if (!picked) return new Response("", { status: 404 });
    try {
      const data = await fs.readFile(picked.file);
      return new Response(new Uint8Array(data), {
        headers: { "content-type": mimeFor(picked.ext) },
      });
    } catch {
      return new Response("", { status: 404 });
    }
  });

  protocol.handle("game-thumb", async (request) => {
    const id = idFrom(request.url);
    const coversDir = ctx.getCoversDir();
    const full = await pickCover(coversDir, id);
    if (!full) return new Response("", { status: 404 });

    const thumbsDir = path.join(coversDir, "thumbs");
    const thumb = path.join(thumbsDir, `${id}.jpg`);
    try {
      const [src, cached] = await Promise.all([fs.stat(full.file), fs.stat(thumb)]);
      if (cached.mtimeMs >= src.mtimeMs) {
        const data = await fs.readFile(thumb);
        return new Response(new Uint8Array(data), { headers: { "content-type": "image/jpeg" } });
      }
    } catch {
      /* no cache yet, build one */
    }

    const source = nativeImage.createFromPath(full.file);
    if (source.isEmpty()) return new Response("", { status: 404 });
    const { width } = source.getSize();
    const scaled =
      width > THUMB_WIDTH
        ? source.resize({ width: THUMB_WIDTH, quality: "good" })
        : source;
    const data = scaled.toJPEG(82);
    try {
      await fs.mkdir(thumbsDir, { recursive: true });
      await fs.writeFile(thumb, data);
    } catch {
      /* a full-size cover still works if the cache cannot be written */
    }
    return new Response(new Uint8Array(data), { headers: { "content-type": "image/jpeg" } });
  });

  protocol.handle("app-bg", async () => {
    const bgDir = path.dirname(ctx.getStorePath());
    for (const ext of COVER_EXTS) {
      const file = path.join(bgDir, `background${ext}`);
      try {
        const data = await fs.readFile(file);
        return new Response(new Uint8Array(data), { headers: { "content-type": mimeFor(ext) } });
      } catch {
        /* try next ext */
      }
    }
    return new Response("", { status: 404 });
  });
}
