// The rescan cache exists so adding one game does not re-walk the whole library.
// These guard the cases that can silently lose a game: a stale reuse, a folder
// that vanished, and a root that cannot be read at all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { scanLibraryCached } = require("../dist-electron/scan.js");

function lib() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-cache-"));
  fs.mkdirSync(path.join(root, "Cat A", "Game One"), { recursive: true });
  fs.writeFileSync(path.join(root, "Cat A", "Game One", "one.exe"), "x");
  return root;
}

test("a first scan returns games and a cache", async () => {
  const root = lib();
  const { games, cache } = await scanLibraryCached([root], null);
  assert.equal(games.length, 1);
  assert.equal(games[0].title, "Game One");
  assert.ok(cache.roots[root], "cache should hold the root");
  fs.rmSync(root, { recursive: true, force: true });
});

test("an unchanged folder is replayed from the cache, not re-walked", async () => {
  const root = lib();
  const first = await scanLibraryCached([root], null);
  // Backdate the cache so the settle window does not force a walk.
  const stale = JSON.parse(JSON.stringify(first.cache));
  for (const name of Object.keys(stale.roots[root].entries)) {
    // A walk that happened long ago: well outside the settle window.
    stale.roots[root].entries[name].scannedAt = Date.now() + 10000;
  }
  const second = await scanLibraryCached([root], stale);
  assert.equal(second.games.length, 1);
  assert.equal(second.games[0].title, "Game One");
  fs.rmSync(root, { recursive: true, force: true });
});

test("a game added to an existing category is picked up", async () => {
  const root = lib();
  const first = await scanLibraryCached([root], null);
  const stale = JSON.parse(JSON.stringify(first.cache));
  for (const name of Object.keys(stale.roots[root].entries)) {
    stale.roots[root].entries[name].scannedAt = Date.now() + 10000;
  }

  const added = path.join(root, "Cat A", "Game Two");
  fs.mkdirSync(added, { recursive: true });
  fs.writeFileSync(path.join(added, "two.exe"), "x");
  // Move mtime into the past but newer than the cached walk: changed since
  // last scan, yet outside the settle window, so the real walk path is used.
  const changed = new Date(Date.now() - 5000);
  fs.utimesSync(path.join(root, "Cat A"), changed, changed);
  for (const name of Object.keys(stale.roots[root].entries)) {
    stale.roots[root].entries[name].scannedAt = Date.now() - 10000;
  }

  const second = await scanLibraryCached([root], stale);
  const titles = second.games.map((g) => g.title).sort();
  assert.deepEqual(titles, ["Game One", "Game Two"]);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a folder modified just now is re-walked rather than trusted", async () => {
  const root = lib();
  const first = await scanLibraryCached([root], null);
  // Cache claims a walk far in the future, but the folder's mtime is newer
  // than the settle window allows, so the walk must happen again.
  const fresh = JSON.parse(JSON.stringify(first.cache));
  const entry = fresh.roots[root].entries["Cat A"];
  entry.scannedAt = 1; // walked long ago, but next check uses mtime
  entry.mtimeMs = Date.now() + 60000; // folder "changed" after that walk
  entry.games = []; // a stale empty list: only a real walk can restore the game

  const second = await scanLibraryCached([root], fresh);
  assert.equal(second.games.length, 1, "a changed folder must not be replayed");
  assert.equal(second.games[0].title, "Game One");
  fs.rmSync(root, { recursive: true, force: true });
});

test("an unreadable root throws instead of returning an empty library", async () => {
  const missing = path.join(os.tmpdir(), "definitely-not-a-real-root-xyz");
  await assert.rejects(
    () => scanLibraryCached([missing], null),
    /unavailable/i,
    "a missing root must never look like an empty library",
  );
});

test("per-root flat mode treats nested exe subfolders as single games", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-flat-"));
  fs.mkdirSync(path.join(root, "NestedGame", "bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "NestedGame", "bin", "NestedGame.exe"), "x");

  const { games } = await scanLibraryCached([root], null, {
    rootModes: { [root]: "flat" },
  });
  assert.equal(games.length, 1);
  assert.equal(games[0].title, "NestedGame");
  assert.equal(games[0].category, path.basename(root));
  fs.rmSync(root, { recursive: true, force: true });
});

test("recursive mode stops at game folders at arbitrary depth", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-rec-"));
  fs.mkdirSync(path.join(root, "2024", "Developer A", "Visual Novel X", "data"), { recursive: true });
  fs.writeFileSync(path.join(root, "2024", "Developer A", "Visual Novel X", "vnx.exe"), "x");
  fs.writeFileSync(path.join(root, "2024", "Developer A", "Visual Novel X", "data", "tool.exe"), "x");

  const { games } = await scanLibraryCached([root], null, {
    rootModes: { [root]: "recursive" },
  });
  assert.equal(games.length, 1);
  assert.equal(games[0].title, "Visual Novel X");
  assert.equal(games[0].parentFolder, "Developer A");
  fs.rmSync(root, { recursive: true, force: true });
});

test("partial offline root keeps cached games while online root still scans", async () => {
  const online = lib();
  const offline = fs.mkdtempSync(path.join(os.tmpdir(), "scan-offline-"));
  fs.mkdirSync(path.join(offline, "Cat B", "Game Two"), { recursive: true });
  fs.writeFileSync(path.join(offline, "Cat B", "Game Two", "two.exe"), "x");

  const first = await scanLibraryCached([online, offline], null);
  assert.equal(first.games.length, 2);

  fs.rmSync(offline, { recursive: true, force: true });
  const second = await scanLibraryCached([online, offline], first.cache);
  assert.deepEqual(second.offlineRoots, [offline]);
  assert.equal(second.games.length, 2, "cached games from offline root should be preserved");
  fs.rmSync(online, { recursive: true, force: true });
});

test("skipped folders are reported and ignoredFolders filters them out", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-skip-"));
  const emptyGame = path.join(root, "Cat A", "Unextracted");
  fs.mkdirSync(emptyGame, { recursive: true });

  const first = await scanLibraryCached([root], null);
  assert.equal(first.skipped.length, 1);
  assert.equal(first.skipped[0].name, "Unextracted");

  const second = await scanLibraryCached([root], null, {
    ignoredFolders: [emptyGame],
  });
  assert.equal(second.skipped.length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test("mergeStoreWithRelinks carries metadata across category folder moves", async () => {
  const { mergeStoreWithRelinks } = require("../dist-electron/store.js");
  const prev = [
    {
      id: "old123",
      title: "Custom Title",
      exe: "D:\\Games\\CatA\\MyVN\\game.exe",
      workdir: "D:\\Games\\CatA\\MyVN",
      parentFolder: "CatA",
      category: "CatA",
      categorySource: "folder",
      folder: "MyVN",
      rel: "CatA/MyVN",
      playtimeSeconds: 3600,
      favorite: true,
    },
  ];
  const scanned = [
    {
      id: "new456",
      title: "MyVN",
      exe: "D:\\Games\\CatB\\MyVN\\game.exe",
      workdir: "D:\\Games\\CatB\\MyVN",
      parentFolder: "CatB",
      category: "CatB",
      categorySource: "folder",
      folder: "MyVN",
      rel: "CatB/MyVN",
    },
  ];
  const { games, relinks } = mergeStoreWithRelinks(scanned, prev);
  assert.equal(games[0].playtimeSeconds, 3600);
  assert.equal(games[0].favorite, true);
  assert.equal(games[0].category, "CatB");
  assert.deepEqual(relinks, [{ fromId: "old123", toId: "new456" }]);
});
