import { existsSync, promises as fs } from "node:fs";
import path from "node:path";

export const COVER_EXTS = [".png", ".jpg", ".jpeg", ".webp"] as const;

/** Grid tiles are ~170px wide; 380 covers them on a 2x display without waste. */
export const THUMB_WIDTH = 380;

export function idFrom(url: string): string {
  return url.replace(/^game-(cover|thumb):\/\//, "").split("/")[0]?.split("?")[0] ?? "";
}

export function mimeFor(ext: string): string {
  return ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
}

/** Newest cover out of the four extensions; covers can be re-fetched in any format. */
export async function pickCover(
  coversDir: string,
  id: string,
): Promise<{ file: string; ext: string } | null> {
  let picked: { file: string; ext: string; mtime: number } | null = null;
  for (const ext of COVER_EXTS) {
    const file = path.join(coversDir, `${id}${ext}`);
    try {
      const st = await fs.stat(file);
      if (!picked || st.mtimeMs > picked.mtime) picked = { file, ext, mtime: st.mtimeMs };
    } catch {
      /* try next ext */
    }
  }
  return picked ? { file: picked.file, ext: picked.ext } : null;
}

/**
 * A rename changes the game id, and covers are named by id, so carry the file
 * across or the artwork is orphaned.
 */
export async function moveCover(dir: string, fromId: string, toId: string): Promise<void> {
  if (fromId === toId) return;
  for (const ext of COVER_EXTS) {
    const from = path.join(dir, `${fromId}${ext}`);
    if (!existsSync(from)) continue;
    try {
      await fs.rename(from, path.join(dir, `${toId}${ext}`));
    } catch {
      /* a missing cover is cosmetic; never block the rename */
    }
  }
}

/** Downloads a VNDB cover into the local covers dir (offline-friendly, no hotlinks). */
export async function saveCover(coversDir: string, gameId: string, url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const buf = new Uint8Array(await res.arrayBuffer());
    // Refuse cached art only when it is too small to be useful.
    if (!isUsableCover(buf)) return false;
    const ext = url.toLowerCase().endsWith(".png") ? ".png" : ".jpg";
    // Drop any other-format copy so the newest-wins lookup cannot show a stale cover.
    for (const other of COVER_EXTS) {
      if (other === ext) continue;
      await fs.rm(path.join(coversDir, `${gameId}${other}`), { force: true });
    }
    await fs.writeFile(path.join(coversDir, `${gameId}${ext}`), buf);
    return true;
  } catch {
    return false;
  }
}

/** Reads JPEG/PNG dimensions and rejects only covers too small to fill a box. */
export function isUsableCover(buf: Uint8Array): boolean {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let w = 0;
  let h = 0;

  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 8) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        h = b.readUInt16BE(i + 5);
        w = b.readUInt16BE(i + 7);
        break;
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  } else if (b.slice(0, 8).toString("hex") === "89504e470d0a1a0a") {
    w = b.readUInt32BE(16);
    h = b.readUInt32BE(20);
  }

  if (!w || !h) return true; // unknown format: let the CSS crop it rather than drop it
  // Landscape art is fine (the box crops it); only tiny images are useless.
  return w >= 150;
}
