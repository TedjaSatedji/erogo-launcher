#!/usr/bin/env node
/**
 * Standalone CLI utility to refresh VNDB details (ageRating, imageSexual,
 * relations, screenshots) for already-matched entries in library.json.
 *
 * Close the launcher before running so it doesn't overwrite library.json.
 * Usage:
 *   node scripts/refresh-vndb.mjs          # only entries missing new fields
 *   node scripts/refresh-vndb.mjs --all    # force-refresh every VNDB entry
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { lookupById } = require("../dist-electron/vndb.js");

const args = process.argv.slice(2);
const forceAll = args.includes("--all");
const customPath = args.find((a) => !a.startsWith("--"));

const appData = process.env.APPDATA;
if (!customPath && !appData) {
  console.error("Could not locate APPDATA. Pass the path to library.json as an argument.");
  process.exit(1);
}

const storeFile = customPath ?? path.join(appData, "eroge-launcher", "library.json");
const raw = await fs.readFile(storeFile, "utf8");
const store = JSON.parse(raw);

const needsRefresh = (g) => {
  if (!g.vndbId) return false;
  if (forceAll || !g.vndb) return true;
  return (
    g.vndb.ageRating === undefined ||
    g.vndb.imageSexual === undefined ||
    g.vndb.relations === undefined ||
    g.vndb.screenshots === undefined
  );
};

const pending = (store.games ?? []).filter(needsRefresh);
console.log(`Store: ${storeFile}`);
console.log(`Refreshing ${pending.length} VNDB entries...`);

let updated = 0;
for (let i = 0; i < pending.length; i++) {
  const game = pending[i];
  const match = await lookupById(game.vndbId);
  if (match) {
    game.vndb = {
      title: match.title,
      alttitle: match.alttitle,
      released: match.released,
      developer: match.developer,
      rating: match.rating,
      votecount: match.votecount,
      lengthMinutes: match.lengthMinutes,
      description: match.description,
      tags: match.tags,
      ageRating: match.ageRating ?? null,
      imageSexual: match.imageSexual ?? null,
      relations: match.relations ?? [],
      screenshots: match.screenshots ?? [],
    };
    updated++;
    console.log(
      `[${i + 1}/${pending.length}] ${game.title} (${game.vndbId}) -> age=${game.vndb.ageRating ?? "none"}, coverSexual=${game.vndb.imageSexual ?? "?"}, rels=${game.vndb.relations.length}, shots=${game.vndb.screenshots.length}`,
    );
  } else {
    console.log(`[${i + 1}/${pending.length}] ${game.title} (${game.vndbId}) -> lookup failed`);
  }
  if (i < pending.length - 1) {
    await new Promise((r) => setTimeout(r, 320));
  }
}

const tmp = `${storeFile}.tmp`;
await fs.writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
await fs.rename(tmp, storeFile);
console.log(`Done. Updated ${updated}/${pending.length} entries.`);
