// Guards cover path resolution, format detection, and VNDB detail mapping.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { idFrom, mimeFor, pickCover, moveCover, isUsableCover } = require("../dist-electron/covers.js");
const { storeVndb } = require("../dist-electron/context.js");

test("idFrom extracts the game id from cover and thumb URLs", () => {
  assert.equal(idFrom("game-cover://abc123?t=999"), "abc123");
  assert.equal(idFrom("game-thumb://xyz789/extra"), "xyz789");
});

test("mimeFor maps extensions to image content types", () => {
  assert.equal(mimeFor(".png"), "image/png");
  assert.equal(mimeFor(".webp"), "image/webp");
  assert.equal(mimeFor(".jpg"), "image/jpeg");
});

test("pickCover chooses the newest cover across extensions and moveCover renames it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erogo-covers-"));
  const oldJpg = path.join(dir, "g1.jpg");
  const newPng = path.join(dir, "g1.png");
  fs.writeFileSync(oldJpg, "old");
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(newPng, "new");

  const picked = await pickCover(dir, "g1");
  assert.equal(picked?.file, newPng);
  assert.equal(picked?.ext, ".png");

  await moveCover(dir, "g1", "g2");
  assert.equal(fs.existsSync(newPng), false);
  assert.equal(fs.existsSync(path.join(dir, "g2.png")), true);
});

test("isUsableCover rejects tiny PNGs and keeps normal ones", () => {
  const makePng = (w, h) => {
    const buf = Buffer.alloc(24);
    Buffer.from("89504e470d0a1a0a", "hex").copy(buf, 0);
    buf.writeUInt32BE(w, 16);
    buf.writeUInt32BE(h, 20);
    return new Uint8Array(buf);
  };
  assert.equal(isUsableCover(makePng(100, 200)), false);
  assert.equal(isUsableCover(makePng(300, 400)), true);
});

test("storeVndb copies match fields onto the game record", () => {
  const game = { id: "g1" };
  storeVndb(game, {
    id: "v17",
    title: "Ever17",
    alttitle: null,
    coverUrl: null,
    released: "2002-08-29",
    developer: "KID",
    rating: 85,
    votecount: 1000,
    lengthMinutes: 1800,
    description: "Underwater theme park.",
    tags: ["Mystery"],
    ageRating: "15+",
    imageSexual: 0,
    relations: [{ id: "v13", title: "Remember11", relation: "ser" }],
    screenshots: [],
    score: 1,
  });
  assert.equal(game.vndbId, "v17");
  assert.equal(game.vndb.ageRating, "15+");
  assert.equal(game.vndb.relations.length, 1);
});
