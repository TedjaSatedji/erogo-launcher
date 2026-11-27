// Matching quality decides whether covers get auto-applied, so it needs a check.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { similarity, normalizeTitle, CONFIDENT, pickCoverUrl } = require("../dist-electron/vndb.js");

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
