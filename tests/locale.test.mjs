// The Japanese profile GUID is generated per Locale Emulator install, so it must
// be read from LEConfig.xml. A hardcoded GUID launches nothing at all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { findJapaneseProfile, readProfiles } = require("../dist-electron/locale.js");

function writeConfig(dir, body) {
  fs.writeFileSync(path.join(dir, "LEConfig.xml"), body, "utf8");
}

test("reads the Japanese profile guid from LEConfig.xml", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "le-test-"));
  writeConfig(
    dir,
    `<?xml version="1.0" encoding="utf-8"?>
<LEConfig><Profiles>
  <Profile Name="Run in Japanese" Guid="fb6a4cd2-c4cd-4d09-a2c5-67bc179e92e5" MainMenu="false">
    <Location>ja-JP</Location>
  </Profile>
  <Profile Name="Run in Japanese (Admin)" Guid="93c94adb-72c9-4a3e-b9dd-d0817f3f0e47" MainMenu="false">
    <Location>ja-JP</Location>
  </Profile>
</Profiles></LEConfig>`,
  );

  const profiles = await readProfiles(path.join(dir, "LEProc.exe"));
  assert.equal(profiles.length, 2);

  const jp = await findJapaneseProfile(path.join(dir, "LEProc.exe"));
  assert.equal(jp.guid, "fb6a4cd2-c4cd-4d09-a2c5-67bc179e92e5");
  // The admin profile must not win: it would trigger a UAC prompt.
  assert.ok(!/admin/i.test(jp.name));

  fs.rmSync(dir, { recursive: true, force: true });
});

test("returns null when no config exists", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "le-test-"));
  const jp = await findJapaneseProfile(path.join(dir, "LEProc.exe"));
  assert.equal(jp, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("profiles are parsed with their guids intact", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "le-test-"));
  writeConfig(
    dir,
    `<LEConfig><Profiles><Profile Name="Run in Japanese" Guid="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"/></Profiles></LEConfig>`,
  );
  const p = await readProfiles(path.join(dir, "LEProc.exe"));
  assert.deepEqual(p, [{ name: "Run in Japanese", guid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }]);
  fs.rmSync(dir, { recursive: true, force: true });
});
