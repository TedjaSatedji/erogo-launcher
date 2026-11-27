// Route guessing reads VNDB's cast list, so the part that can go wrong quietly
// is picking the wrong characters out of a response. fetch is stubbed so these
// pin the filtering rules without a network round-trip.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { fetchRoutes } = require("../dist-electron/vndb.js");

/** Runs fetchRoutes against a canned character response. */
async function withCast(vndbId, results) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ results }) };
  };
  try {
    const names = await fetchRoutes(vndbId);
    return { names, call: calls[0] };
  } finally {
    globalThis.fetch = real;
  }
}

const cast = (name, role, vn = "v16044") => ({ id: name, name, vns: [{ id: vn, role }] });

test("only primaries are routes; the protagonist and side cast are not", async () => {
  // Shape copied from a real v16044 (Sanoba Witch) response.
  const { names } = await withCast("v16044", [
    cast("Ayachi Nene", "primary"),
    cast("Inaba Meguru", "primary"),
    cast("Hoshina Shuuji", "main"),
    cast("Kaidou Hideaki", "side"),
    cast("Kariya Wakana", "side"),
  ]);
  assert.deepEqual(names, ["Ayachi Nene", "Inaba Meguru"]);
});

test("the role is read for this VN, not one the character also appears in", async () => {
  // A side character elsewhere must not become a route here.
  const { names } = await withCast("v1", [
    { id: "c1", name: "Route Heroine", vns: [{ id: "v1", role: "primary" }, { id: "v2", role: "side" }] },
    { id: "c2", name: "Side Elsewhere", vns: [{ id: "v2", role: "primary" }, { id: "v1", role: "side" }] },
  ]);
  assert.deepEqual(names, ["Route Heroine"]);
});

test("order follows VNDB's cast order and duplicates collapse", async () => {
  const { names } = await withCast("v16044", [
    cast("Inaba Meguru", "primary"),
    cast("Ayachi Nene", "primary"),
    cast("Inaba Meguru", "primary"),
  ]);
  assert.deepEqual(names, ["Inaba Meguru", "Ayachi Nene"]);
});

test("queries the character endpoint filtered to the VN", async () => {
  const { call } = await withCast("v16044", []);
  assert.match(call.url, /\/kana\/character$/);
  assert.deepEqual(call.body.filters, ["vn", "=", ["id", "=", "v16044"]]);
});

test("a malformed id is rejected without a request", async () => {
  const real = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return { ok: true, json: async () => ({ results: [] }) };
  };
  try {
    assert.deepEqual(await fetchRoutes("not-an-id"), []);
    assert.equal(called, false, "a bad id must not hit the network");
  } finally {
    globalThis.fetch = real;
  }
});

test("a missing or failing response is empty, not a crash", async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
    assert.deepEqual(await fetchRoutes("v1"), []);

    globalThis.fetch = async () => {
      throw new Error("offline");
    };
    assert.deepEqual(await fetchRoutes("v1"), []);

    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
    assert.deepEqual(await fetchRoutes("v1"), [], "no results field is still safe");
  } finally {
    globalThis.fetch = real;
  }
});

test("characters with no name are skipped", async () => {
  const { names } = await withCast("v1", [
    { id: "c1", vns: [{ id: "v1", role: "primary" }] },
    cast("Real Name", "primary", "v1"),
  ]);
  assert.deepEqual(names, ["Real Name"]);
});
