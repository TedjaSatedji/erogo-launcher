// Headless end-to-end test of the metadata IPC path: scan -> lookup -> cover save.
// Avoids fighting the real window with synthetic mouse events.
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const { scanLibrary } = require("../dist-electron/scan.js");
const { lookupGame, CONFIDENT } = require("../dist-electron/vndb.js");

const root = process.argv[2];
const limit = Number(process.argv[3] ?? 12);
if (!root) {
  console.error("usage: node scripts/metae2e.cjs <library root> [limit]");
  process.exit(1);
}

(async () => {
  const coversDir = path.join(os.tmpdir(), "eroge-covers-test");
  fs.mkdirSync(coversDir, { recursive: true });

  const games = (await scanLibrary([root])).slice(0, limit);
  let saved = 0;
  let reviewed = 0;
  let none = 0;

  for (const g of games) {
    const m = await lookupGame(g.folder);
    if (m && m.score >= CONFIDENT && m.coverUrl) {
      const res = await fetch(m.coverUrl);
      if (!res.ok) {
        console.log(`FAIL   ${g.folder}: cover ${res.status}`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(path.join(coversDir, `${g.id}.jpg`), buf);
      saved++;
      console.log(`SAVED  ${g.folder} -> ${m.title} (${(m.score * 100).toFixed(0)}%) ${buf.length}b`);
    } else if (m) {
      reviewed++;
      console.log(`REVIEW ${g.folder} -> ${m.title} (${(m.score * 100).toFixed(0)}%)`);
    } else {
      none++;
      console.log(`NONE   ${g.folder}`);
    }
    await new Promise((r) => setTimeout(r, 320));
  }

  console.log(`\nsaved=${saved} review=${reviewed} none=${none}`);
  console.log(`covers in ${coversDir}: ${fs.readdirSync(coversDir).length}`);
})();
