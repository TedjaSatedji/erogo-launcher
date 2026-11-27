// Live VNDB check: how many of the real library folders would auto-apply?
// Usage: node scripts/metadry.cjs "<library root>" [limit]
const { scanLibrary } = require("../dist-electron/scan.js");
const { lookupGame, CONFIDENT } = require("../dist-electron/vndb.js");

const root = process.argv[2];
const limit = Number(process.argv[3] ?? 40);
if (!root) {
  console.error("usage: node scripts/metadry.cjs <library root> [limit]");
  process.exit(1);
}

(async () => {
  const games = (await scanLibrary([root])).slice(0, limit);
  let strong = 0;
  let weak = 0;
  let none = 0;

  for (const g of games) {
    const m = await lookupGame(g.folder);
    if (!m) {
      none++;
      console.log(`NONE   ${g.folder}`);
    } else if (m.score >= CONFIDENT) {
      strong++;
      console.log(`AUTO   ${g.folder}  ->  ${m.title} (${(m.score * 100).toFixed(0)}%)`);
    } else {
      weak++;
      console.log(`REVIEW ${g.folder}  ->  ${m.title} (${(m.score * 100).toFixed(0)}%)`);
    }
    await new Promise((r) => setTimeout(r, 320)); // stay under VNDB rate limit
  }

  console.log(`\nauto=${strong} review=${weak} none=${none} of ${games.length}`);
})();
