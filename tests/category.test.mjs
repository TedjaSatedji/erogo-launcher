// Category is a browsable label, deliberately separate from the folder on disk.
// These guard the two things most likely to regress: rescans and flat roots.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { mergeStore } = require("../dist-electron/store.js");
const { scanLibrary } = require("../dist-electron/scan.js");

function game(overrides) {
  return {
    id: "a1",
    title: "Demo",
    exe: "C:\\lib\\HQ Eroge\\Demo\\game.exe",
    workdir: "C:\\lib\\HQ Eroge\\Demo",
    parentFolder: "HQ Eroge",
    category: "HQ Eroge",
    categorySource: "folder",
    folder: "Demo",
    rel: "HQ Eroge/Demo",
    ...overrides,
  };
}

test("a hand-assigned category survives a rescan", () => {
  const previous = [game({ category: "Favourites", categorySource: "custom" })];
  const fresh = [game({})];
  const merged = mergeStore(fresh, previous);
  assert.equal(merged[0].category, "Favourites");
  assert.equal(merged[0].categorySource, "custom");
});

test("a folder-derived category follows the folder, not the old value", () => {
  // Simulates the user moving/renaming the folder: the fresh scan wins.
  const previous = [game({ category: "Old Folder Name", categorySource: "folder" })];
  const fresh = [game({ category: "New Folder Name", parentFolder: "New Folder Name" })];
  const merged = mergeStore(fresh, previous);
  assert.equal(merged[0].category, "New Folder Name");
});

test("parentFolder is always taken from the scan", () => {
  const previous = [game({ parentFolder: "Stale" })];
  const merged = mergeStore([game({})], previous);
  assert.equal(merged[0].parentFolder, "HQ Eroge");
});

test("a game directly under a root is filed under the root name", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "flat-root-"));
  // Flat: <root>/KAKURENBO/kakurenbo.exe  (no category folder)
  const gameDir = path.join(root, "KAKURENBO");
  fs.mkdirSync(gameDir, { recursive: true });
  fs.writeFileSync(path.join(gameDir, "kakurenbo.exe"), "x");

  const games = await scanLibrary([root]);
  assert.equal(games.length, 1, "should find exactly one game");
  assert.equal(games[0].title, "KAKURENBO");
  // Filed under the root's name, not its own folder name.
  assert.equal(games[0].category, path.basename(root));
  assert.equal(games[0].categorySource, "folder");

  fs.rmSync(root, { recursive: true, force: true });
});

test("a flat game's subfolders are not treated as separate games", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "flat-tools-"));
  // <root>/Game/Game.exe plus a bundled toolkit subfolder.
  const gameDir = path.join(root, "Game");
  const toolDir = path.join(gameDir, "[UTILITY] KKManager");
  fs.mkdirSync(toolDir, { recursive: true });
  fs.writeFileSync(path.join(gameDir, "Game.exe"), "x");
  fs.writeFileSync(path.join(toolDir, "KKManager.exe"), "x");

  const games = await scanLibrary([root]);
  assert.equal(games.length, 1, "the toolkit must not become a game");
  assert.equal(games[0].title, "Game");

  fs.rmSync(root, { recursive: true, force: true });
});

test("a categorised root still files games under their parent folder", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cat-root-"));
  // <root>/HQ Eroge/Demo/Demo.exe
  const catDir = path.join(root, "HQ Eroge", "Demo");
  fs.mkdirSync(catDir, { recursive: true });
  fs.writeFileSync(path.join(catDir, "Demo.exe"), "x");

  const games = await scanLibrary([root]);
  assert.equal(games.length, 1);
  assert.equal(games[0].category, "HQ Eroge");
  assert.equal(games[0].parentFolder, "HQ Eroge");
  assert.equal(games[0].folder, "Demo");

  fs.rmSync(root, { recursive: true, force: true });
});
