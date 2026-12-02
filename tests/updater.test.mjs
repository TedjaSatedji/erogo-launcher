import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const {
  GITHUB_RELEASES_URL,
  releaseUrlFor,
  isNewerVersion,
  isPortableBuild,
  formatUpdaterError,
} = require("../dist-electron/updater.js");

test("isNewerVersion compares semver strings with optional v prefix and prereleases", () => {
  assert.equal(isNewerVersion("1.2.0", "1.1.0"), true);
  assert.equal(isNewerVersion("v2.0.0", "1.9.9"), true);
  assert.equal(isNewerVersion("1.1.1", "1.1.0"), true);
  assert.equal(isNewerVersion("1.1.0", "1.1.0"), false);
  assert.equal(isNewerVersion("v1.0.9", "1.1.0"), false);
  assert.equal(isNewerVersion("1.2.0", "1.2.0-beta.1"), true);
  assert.equal(isNewerVersion("1.2.0-beta.2", "1.2.0"), false);
  assert.equal(isNewerVersion("invalid", "1.1.0"), false);
});

test("releaseUrlFor builds tag URLs and falls back to latest", () => {
  assert.equal(releaseUrlFor("1.2.0"), `${GITHUB_RELEASES_URL}/tag/v1.2.0`);
  assert.equal(releaseUrlFor("v1.2.0"), `${GITHUB_RELEASES_URL}/tag/v1.2.0`);
  assert.equal(releaseUrlFor("  "), `${GITHUB_RELEASES_URL}/latest`);
  assert.equal(releaseUrlFor(null), `${GITHUB_RELEASES_URL}/latest`);
});

test("isPortableBuild checks PORTABLE_EXECUTABLE_DIR", () => {
  assert.equal(isPortableBuild({ PORTABLE_EXECUTABLE_DIR: "D:\\Portable" }), true);
  assert.equal(isPortableBuild({ PORTABLE_EXECUTABLE_DIR: "" }), false);
  assert.equal(isPortableBuild({}), false);
});

test("formatUpdaterError returns concise single-line messages", () => {
  assert.equal(formatUpdaterError(new Error("net::ERR_CONNECTION_TIMED_OUT\nat stack")), "net::ERR_CONNECTION_TIMED_OUT");
  assert.equal(formatUpdaterError("  Plain error  "), "Plain error");
  assert.equal(formatUpdaterError(null), "Update check failed.");
  const long = "x".repeat(220);
  assert.equal(formatUpdaterError(new Error(long)).length, 180);
});
