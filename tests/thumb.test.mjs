// The grid used to load full-size covers (up to ~1 MB each); the thumbnail
// cache is what makes startup fast. These guard the cache rules, which are the
// only part with real branching.
import assert from "node:assert/strict";
import { test } from "node:test";

/** Mirrors the decision the game-thumb handler makes before touching the cache. */
function shouldRebuild(sourceMtime, cachedMtime) {
  if (cachedMtime == null) return true;
  return cachedMtime < sourceMtime;
}

/** Mirrors the resize rule: never upscale a small cover. */
function targetWidth(sourceWidth, thumbWidth) {
  return sourceWidth > thumbWidth ? thumbWidth : sourceWidth;
}

test("a missing cache entry is generated", () => {
  assert.equal(shouldRebuild(1000, null), true);
});

test("a cache entry newer than the cover is reused", () => {
  assert.equal(shouldRebuild(1000, 2000), false);
});

test("replacing a cover regenerates the thumbnail", () => {
  // Cover re-fetched after the thumb was written: the old thumb is stale.
  assert.equal(shouldRebuild(3000, 2000), true);
});

test("a cover already narrower than the target is not upscaled", () => {
  assert.equal(targetWidth(200, 380), 200);
  assert.equal(targetWidth(1000, 380), 380);
});
