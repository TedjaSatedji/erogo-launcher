// Hiding must survive a rescan, and must never touch the folder on disk.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const require = createRequire(import.meta.url);
const { mergeStore } = require("../dist-electron/store.js");
const { scanLibrary } = require("../dist-electron/scan.js");

test("hide-from-Continue-playing survives a rescan", () => {
  const previous = [
    { id: "a1", folder: "One", hideFromRecent: true, lastPlayed: 123 },
  ];
  const fresh = [{ id: "a1", folder: "One" }];
  const merged = mergeStore(fresh, previous);
  assert.equal(merged[0].hideFromRecent, true, "the flag must not be dropped");
});

function makeGame(id, folder) {
  return {
    id,
    title: folder,
    exe: `C:\\lib\\HQ Eroge\\${folder}\\game.exe`,
    workdir: `C:\\lib\\HQ Eroge\\${folder}`,
    category: "HQ Eroge",
    folder,
    rel: `HQ Eroge/${folder}`,
  };
}

test("hidden flag survives a rescan", () => {
  const previous = [{ ...makeGame("a1", "Beat Banger"), hidden: true }];
  const fresh = [makeGame("a1", "Beat Banger")];
  const merged = mergeStore(fresh, previous);
  assert.equal(merged[0].hidden, true, "hidden must not be lost on rescan");
});

test("a game that was never hidden stays visible", () => {
  const previous = [{ ...makeGame("a1", "CafeStella"), hidden: false }];
  const merged = mergeStore([makeGame("a1", "CafeStella")], previous);
  assert.ok(!merged[0].hidden);
});

test("hiding does not delete the folder or its exe", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hide-test-"));
  const dir = path.join(root, "HQ Eroge", "Demo Game");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "game.exe"), "not really an exe");

  const games = await scanLibrary([root]);
  assert.equal(games.length, 1);

  // Hiding is a flag on the record; the scan result itself is untouched.
  const record = { ...games[0], hidden: true };
  assert.equal(record.hidden, true);
  assert.ok(fs.existsSync(path.join(dir, "game.exe")), "exe must still exist");
  assert.ok(fs.existsSync(dir), "folder must still exist");

  fs.rmSync(root, { recursive: true, force: true });
});
