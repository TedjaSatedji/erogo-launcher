// Renaming touches the user's real folders, so the refusal rules need a check.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { sanitizeFolderName, planRename } = require("../dist-electron/rename.js");

test("illegal Windows characters are removed", () => {
  assert.equal(sanitizeFolderName('Class of 09: "Final" <Cut>'), "Class of 09 Final Cut");
  assert.equal(sanitizeFolderName("A?B*C|D"), "A B C D");
});

test("trailing dots and spaces are stripped (Windows would drop them silently)", () => {
  assert.equal(sanitizeFolderName("Fake Game Title..."), "Fake Game Title");
});

test("reserved device names are escaped", () => {
  assert.equal(sanitizeFolderName("CON"), "CON_game");
  assert.equal(sanitizeFolderName("aux"), "aux_game");
});

test("overlong titles are truncated safely", () => {
  const long = "A".repeat(300);
  const out = sanitizeFolderName(long);
  assert.ok(out.length <= 120, `got ${out.length}`);
});

test("no rename planned when the folder already matches", () => {
  assert.equal(planRename("g1", "CafeStella", "CafeStella", new Set()), null);
});

test("no rename planned for a blank title", () => {
  const p = planRename("g1", "weird", "   ", new Set());
  assert.ok(p?.reason, "should be refused with a reason");
});

test("collision with a sibling folder is refused", () => {
  const taken = new Set(["king of summer"]);
  const p = planRename("g1", "King_of_Summer-0.3.1-full-pc", "King of Summer", taken);
  assert.ok(p?.reason?.includes("already"), `got ${p?.reason}`);
});

test("a clean subtree rename is planned", () => {
  const p = planRename("g1", "adventurer_trainer.0.2.2b-0.2.2b-pc", "Adventurer Trainer", new Set());
  assert.equal(p.proposedFolder, "Adventurer Trainer");
  assert.equal(p.reason, undefined);
});

test("truncation never ends mid-bracket", () => {
  // The real failure: a long title cut at 120 chars ended inside "(Build".
  const long = "Muv-Luv (Director's Cut) " + "x".repeat(100) + " (Build 10364493) (2023.01.27)";
  const out = sanitizeFolderName(long);
  assert.ok(!/[([]$/.test(out), `ended open: ${out}`);
  const opens = (out.match(/[([]/g) || []).length;
  const closes = (out.match(/[)\]]/g) || []).length;
  assert.equal(opens, closes, `unbalanced brackets: ${out}`);
});

test("a longer, unrelated official title is flagged rather than proposed", () => {
  // Romanized titles should not replace a readable English folder name.
  const p = planRename("g1", "YOU and ME and HER - A Love Story", "Kimi to Kanojo to Kanojo no Koi", new Set());
  assert.ok(p?.reason, "expected a refusal with a reason");
});

test("a shorter clean rename is still allowed", () => {
  const p = planRename("g1", "Beat.Banger.v3.3.4.2", "Beat Banger", new Set());
  assert.equal(p.reason, undefined);
});
