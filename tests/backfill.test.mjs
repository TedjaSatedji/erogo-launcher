// The backfill pass only exists to make developer/tags/score usable for games
// already matched to VNDB. These guard its two rules: skip what is fetched,
// and stop when asked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { backfillDetails } = require("../dist-electron/backfill.js");

const match = { developer: "Yuzusoft", rating: 7.1 };
const noop = () => {};

function makeGames() {
  return [
    { id: "unmatched", vndbId: null, vndb: null },
    { id: "pending", vndbId: "v1", vndb: null },
    { id: "done", vndbId: "v2", vndb: { developer: null, rating: null } },
  ];
}

test("only games with an id and no details are looked up", async () => {
  const asked = [];
  const applied = [];
  await backfillDetails(
    makeGames(),
    async (id) => {
      asked.push(id);
      return match;
    },
    (game, m) => applied.push([game.id, m]),
    noop,
    () => false,
    0,
  );
  assert.deepEqual(asked, ["v1"], "the unmatched and the finished game must be skipped");
  assert.deepEqual(applied, [["pending", match]]);
});

test("an empty detail block still counts as fetched", async () => {
  const games = [{ id: "a", vndbId: "v1", vndb: { developer: null, rating: null } }];
  const done = await backfillDetails(games, async () => match, noop, noop, () => false, 0);
  assert.equal(done, 0);
});

test("a failed lookup does not abort the pass", async () => {
  const games = [
    { id: "a", vndbId: "v1", vndb: null },
    { id: "b", vndbId: "v2", vndb: null },
  ];
  const applied = [];
  const done = await backfillDetails(
    games,
    async (id) => {
      if (id === "v1") throw new Error("network");
      return match;
    },
    (game) => applied.push(game.id),
    noop,
    () => false,
    0,
  );
  assert.equal(done, 2);
  assert.deepEqual(applied, ["b"]);
});

test("stopping ends the pass early", async () => {
  const games = [
    { id: "a", vndbId: "v1", vndb: null },
    { id: "b", vndbId: "v2", vndb: null },
  ];
  let calls = 0;
  await backfillDetails(
    games,
    async () => {
      calls++;
      return match;
    },
    noop,
    noop,
    () => calls >= 1,
    0,
  );
  assert.equal(calls, 1);
});
