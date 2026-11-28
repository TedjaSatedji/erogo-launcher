// Matching quality decides whether covers get auto-applied, so it needs a check.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { similarity, normalizeTitle, CONFIDENT, pickCoverUrl, minAgeToRating, fetchAgeRating, officialRelations, pickScreenshots } = require("../dist-electron/vndb.js");

test("normalize strips scene noise", () => {
  assert.equal(normalizeTitle("AnotherChance-v1.33.2-pc"), "another chance");
  assert.equal(normalizeTitle("[Shiravune] Some VN Title"), "some vn title");
  assert.equal(normalizeTitle("Beat.Banger.v3.3.4.2"), "beat banger");
  assert.equal(normalizeTitle("Dohna Dohna Uncensored"), "dohna dohna");
});

test("accents and CamelCase do not destroy the title", () => {
  // "café" used to become "caf stella", which never matched VNDB's spacing.
  assert.equal(normalizeTitle("Café Stella to Shinigami no Chou"), "cafe stella to shinigami no chou");
  // Scene folders drop the space; VNDB keeps it.
  assert.equal(similarity("AnotherChance-v1.33.2-pc", "Another Chance"), 1);
  // CafeStella is a prefix of the full VNDB title, so containment scores it high.
  assert.ok(similarity("CafeStella", "Café Stella to Shinigami no Chou") >= CONFIDENT);
});

test("exact normalized titles score 1", () => {
  assert.equal(similarity("Fake Game Title", "Fake Game Title"), 1);
});

test("containment scores high enough to auto-apply", () => {
  const s = similarity("Aokana Four Rhythms Across the Blue", "Aokana");
  assert.ok(s >= CONFIDENT, `got ${s}`);
});

test("a real VN match clears the confidence bar", () => {
  const s = similarity("Lilium X Triangle", "Lilium x Triangle");
  assert.ok(s >= CONFIDENT, `got ${s}`);
});

test("Rance 10 vs Sengoku Rance must NOT auto-apply", () => {
  // Real false positive from VNDB search: different games sharing a franchise word.
  const s = similarity("Rance 10", "Sengoku Rance");
  assert.ok(s < CONFIDENT, `got ${s}, would have applied a wrong cover`);
});

test("unrelated titles score near zero", () => {
  const s = similarity("Beat Banger", "Class of '09");
  assert.ok(s < 0.3, `got ${s}`);
});

test("landscape art is kept (the box crops it) but tiny art is dropped", () => {
  // VNDB mixes posters, wide banners and tiny thumbs. Showing cropped art beats
  // showing nothing, so only unusably small images are rejected.
  assert.equal(pickCoverUrl({ image: { url: "a.jpg", dims: [600, 900] } }), "a.jpg");
  assert.equal(pickCoverUrl({ image: { url: "b.jpg", dims: [1000, 705] } }), "b.jpg");
  assert.equal(pickCoverUrl({ image: { url: "c.jpg", dims: [100, 100] } }), null);
  assert.equal(pickCoverUrl({ image: null }), null);
});

test("minAgeToRating maps VNDB minage values to standard tiers", () => {
  assert.equal(minAgeToRating(null), null);
  assert.equal(minAgeToRating(undefined), null);
  assert.equal(minAgeToRating(-1), null);
  assert.equal(minAgeToRating(0), "all");
  assert.equal(minAgeToRating(11), "all");
  assert.equal(minAgeToRating(12), "12+");
  assert.equal(minAgeToRating(13), "12+");
  assert.equal(minAgeToRating(15), "15+");
  assert.equal(minAgeToRating(16), "15+");
  assert.equal(minAgeToRating(17), "17+");
  assert.equal(minAgeToRating(18), "18+");
});

test("fetchAgeRating takes the highest release minage and rejects bad ids", async () => {
  assert.equal(await fetchAgeRating("not-an-id"), null);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      results: [{ minage: 0 }, { minage: 15 }, { minage: 18 }, { minage: null }],
    }),
  });
  try {
    assert.equal(await fetchAgeRating("v1234"), "18+");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("officialRelations keeps official deduplicated relations and drops unofficial ones", () => {
  const res = officialRelations([
    { id: "v13", title: "Remember11", relation: "ser", relation_official: true },
    { id: "v13", title: "Remember11", relation: "ser", relation_official: true },
    { id: "v3794", title: "Doujin Crossover", relation: "seq", relation_official: false },
    { id: "v99", title: " ", relation: "fan", relation_official: true },
  ]);
  assert.deepEqual(res, [{ id: "v13", title: "Remember11", relation: "ser" }]);
});

test("pickScreenshots filters non-https urls, sorts cleanest-first, and caps at 10", () => {
  const input = [
    { url: "http://insecure.example/a.jpg", thumbnail: "https://t.vndb.org/t.jpg", sexual: 0, violence: 0 },
    { url: "https://t.vndb.org/explicit.jpg", thumbnail: "https://t.vndb.org/explicit.t.jpg", sexual: 2, violence: 0 },
    { url: "https://t.vndb.org/safe.jpg", thumbnail: null, sexual: 0, violence: 0 },
    { url: "https://t.vndb.org/suggestive.jpg", thumbnail: "https://t.vndb.org/suggestive.t.jpg", sexual: 1, violence: 0 },
  ];
  const res = pickScreenshots(input);
  assert.deepEqual(res, [
    { url: "https://t.vndb.org/safe.jpg", thumbnail: "https://t.vndb.org/safe.jpg", sexual: 0, violence: 0 },
    { url: "https://t.vndb.org/suggestive.jpg", thumbnail: "https://t.vndb.org/suggestive.t.jpg", sexual: 1, violence: 0 },
    { url: "https://t.vndb.org/explicit.jpg", thumbnail: "https://t.vndb.org/explicit.t.jpg", sexual: 2, violence: 0 },
  ]);
});
