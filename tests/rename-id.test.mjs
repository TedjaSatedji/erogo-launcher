// Renaming a folder changes the game's path, and the id hashes that path.
// If the id does not move with it, the rescan sees a brand-new game and the
// VNDB data, cover and play stats silently vanish. This guards that.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { stableId } = require("../dist-electron/scan.js");
const { mergeStore } = require("../dist-electron/store.js");

test("stableId is a pure hash of the relative path", async () => {
  const a = await stableId("hq eroge/kinkoi");
  const b = await stableId("hq eroge/kinkoi");
  assert.equal(a, b);
  assert.notEqual(a, await stableId("hq eroge/demo-uno"));
});

test("after a rename the metadata follows the game to its new id", async () => {
  const oldId = await stableId("hq eroge/kinkoi");
  const newId = await stableId("hq eroge/kin'iro loveriche - golden time-");

  // The stored entry before the rename, with everything worth keeping.
  const before = [
    {
      id: oldId,
      title: "Demo Two",
      exe: "D:\\lib\\HQ Eroge\\demo-one\\game.exe",
      workdir: "D:\\lib\\HQ Eroge\\demo-one",
      parentFolder: "HQ Eroge",
      category: "HQ Eroge",
      categorySource: "folder",
      folder: "demo-one",
      rel: "HQ Eroge/demo-one",
      vndbId: "v123",
      vndb: { developer: "Demo Studio", rating: 7.8 },
      cover: `game-cover://${oldId}`,
      playCount: 3,
    },
  ];

  // What the rescan sees after the folder was renamed on disk.
  const fresh = [
    {
      id: newId,
      title: "Demo Two",
      exe: "D:\\lib\\HQ Eroge\\Demo Two\\game.exe",
      workdir: "D:\\lib\\HQ Eroge\\Demo Two",
      parentFolder: "HQ Eroge",
      category: "HQ Eroge",
      categorySource: "folder",
      folder: "Demo Two",
      rel: "HQ Eroge/Demo Two",
    },
  ];

  // The rename handler rewrites the stored entry's id to the new one, which is
  // what makes this merge find it. Simulate that rewrite.
  const rewritten = before.map((g) => ({ ...g, id: newId, rel: fresh[0].rel, folder: fresh[0].folder }));

  const merged = mergeStore(fresh, rewritten);
  assert.equal(merged[0].vndbId, "v123", "VNDB id must survive the rename");
  assert.equal(merged[0].vndb.developer, "Demo Studio");
  assert.equal(merged[0].playCount, 3);
});

test("without the id rewrite the metadata is lost (regression guard)", async () => {
  const oldId = await stableId("hq eroge/kinkoi");
  const newId = await stableId("hq eroge/renamed");
  const fresh = [
    {
      id: newId,
      title: "X",
      exe: "D:\\lib\\HQ Eroge\\renamed\\x.exe",
      workdir: "D:\\lib\\HQ Eroge\\renamed",
      parentFolder: "HQ Eroge",
      category: "HQ Eroge",
      categorySource: "folder",
      folder: "renamed",
      rel: "HQ Eroge/renamed",
    },
  ];
  const stale = [{ ...fresh[0], id: oldId, vndbId: "v123", rel: "HQ Eroge/demo-one" }];
  const merged = mergeStore(fresh, stale);
  assert.equal(merged[0].vndbId, undefined, "documents why the id must move with the folder");
});
