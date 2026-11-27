// One-off sanity check against the real library: prints what the scanner would launch.
// Usage: node scripts/dryrun.cjs "<library root>"
const path = require("node:path");
const { scanLibrary } = require("../dist-electron/scan.js");

const root = process.argv[2];
if (!root) {
  console.error("usage: node scripts/dryrun.cjs <library root>");
  process.exit(1);
}

scanLibrary([root]).then((games) => {
  console.log(`total games: ${games.length}\n`);
  const byCat = new Map();
  for (const g of games) byCat.set(g.category, (byCat.get(g.category) ?? 0) + 1);
  for (const [c, n] of byCat) console.log(`  ${c}: ${n}`);
  console.log("");
  for (const g of games.slice(0, 40)) {
    const rel = path.relative(root, g.exe);
    console.log(`${g.title}\n    -> ${rel}`);
  }
});
