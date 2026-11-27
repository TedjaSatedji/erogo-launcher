// Run: npm test   (plain node, no build step: the module is TS-free logic re-declared via tsc output)
// We test the compiled JS so the shipped code is what is verified.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isJunkExe, scoreExe, titleFromFolder, chooseExe } = require("../dist-electron/pick.js");

test("junk exes are rejected", () => {
  for (const name of [
    "UnityCrashHandler64.exe",
    "unins000.exe",
    "UNINST.EXE",
    "Config.exe",
    "settings.exe",
    "EnvSetting.exe",
    "notification_helper.exe",
    "dxwebsetup.exe",
    "vcredist_x86.exe",
    "AutoUpData.exe",
    "sweet-home-1.01-patch.exe",
    "Saimin_Gakushu_crack.exe",
    "patch.exe",
    // helpers whose names share nothing with an English folder name
    "エンジン設定.exe",
    "ファイル破損チェックツール.exe",
    "存档目录｜SaveData｜セーブデータ.exe",
    "◆魔法闘姫フロスティア_1.0.2.exe",
    // checksum tools sit in rip folders that contain no game at all
    "QuickSFV.EXE",
  ]) {
    assert.equal(isJunkExe(name), true, name);
  }
});

test("real game exes survive the filter", () => {
  for (const name of [
    "Game.exe",
    "SomeVNGame.exe",
    "SomeVNGame English.exe",
    "ExampleGame.exe",
    "Windose.exe",
    "GAME.EXE",
    "夜明けの防衛隊トリニティCE.exe",
    "例示タイトル３.exe",
  ]) {
    assert.equal(isJunkExe(name), false, name);
  }
});

test("folder-name match beats a generic-looking sibling", () => {
  const folder = "ExampleGame";
  const real = scoreExe("C:\\x\\ExampleGame English.exe", folder, 0);
  const alt = scoreExe("C:\\x\\StartUpRP.exe", folder, 0);
  assert.ok(real > alt, `${real} should beat ${alt}`);
});

test("root exe beats a deeply nested one", () => {
  const shallow = scoreExe("C:\\g\\CoolGame.exe", "CoolGame", 0);
  const deep = scoreExe("C:\\g\\bin\\helper\\CoolGame.exe", "CoolGame", 3);
  assert.ok(shallow > deep);
});

test("64-bit build preferred over -32", () => {
  const x64 = scoreExe("C:\\g\\FakeGameTitle.exe", "Fake Game Title", 0);
  const x86 = scoreExe("C:\\g\\FakeGameTitle-32.exe", "Fake Game Title", 0);
  assert.ok(x64 > x86);
});

test("the game exe is picked over the JP config tool", () => {
  // Real folder contents, minus the junk entries excluded by isJunkExe.
  const candidates = [
    { abs: "C:\\g\\夜明けの防衛隊トリニティCE.exe", name: "夜明けの防衛隊トリニティCE.exe", size: 3_672_064, rel: "夜明けの防衛隊トリニティCE.exe" },
    { abs: "C:\\g\\エンジン設定.exe", name: "エンジン設定.exe", size: 10_752, rel: "エンジン設定.exe" },
  ];
  const usable = candidates.filter((c) => !isJunkExe(c.name));
  const pick = chooseExe(usable, "Dawn Guard Trinity Complete Edition");
  assert.equal(pick.name, "夜明けの防衛隊トリニティCE.exe");
});

test("size breaks ties when the folder name matches nothing", () => {
  const pick = chooseExe(
    [
      { abs: "C:\\g\\helper.exe", name: "helper.exe", size: 5_000, rel: "helper.exe" },
      { abs: "C:\\g\\thegame.exe", name: "thegame.exe", size: 80_000_000, rel: "thegame.exe" },
    ],
    "Totally Unrelated Folder",
  );
  assert.equal(pick.name, "thegame.exe");
});

test("a clear name match still beats a bigger unrelated exe", () => {
  const pick = chooseExe(
    [
      { abs: "C:\\g\\CafeStella.exe", name: "CafeStella.exe", size: 900_000, rel: "CafeStella.exe" },
      { abs: "C:\\g\\bloated_helper.exe", name: "bloated_helper.exe", size: 300_000_000, rel: "bloated_helper.exe" },
    ],
    "CafeStella",
  );
  assert.equal(pick.name, "CafeStella.exe");
});

test("titles are cleaned of tags and versions", () => {
  assert.equal(titleFromFolder("[Shiravune] Some VN Title"), "Some VN Title");
  assert.equal(titleFromFolder("AnotherChance-v1.33.2-pc"), "AnotherChance");
  assert.equal(titleFromFolder("SweetHome"), "SweetHome");
  assert.equal(titleFromFolder("Beat.Banger.v3.3.4.2"), "Beat Banger");
  assert.equal(titleFromFolder("himitsunoapartment_ver1.11"), "himitsunoapartment");
  assert.equal(titleFromFolder("Aokana Four Rhythms Across the Blue"), "Aokana Four Rhythms Across the Blue");
  assert.equal(titleFromFolder("Needy Girl Overdose"), "Needy Girl Overdose");
  // JP titles must survive untouched: fullwidth ３ is not a version marker.
  assert.equal(titleFromFolder("例示学園３"), "例示学園３");
  assert.equal(titleFromFolder("ペロペロ☆ツインズ"), "ペロペロ☆ツインズ");
  assert.equal(titleFromFolder("童貞兄妹"), "童貞兄妹");
});

test("trailing numbers in a real title are not eaten as versions", () => {
  // "Class of 09" and "Rance 10" are titles, not versions.
  assert.equal(titleFromFolder("Class of 09"), "Class of 09");
  assert.equal(titleFromFolder("Rance 10"), "Rance 10");
});

test("stacked build/date tags are stripped as whole groups", () => {
  assert.equal(
    titleFromFolder("Muv-Luv (Director's Cut) (Build 10364493) (2023.01.27)"),
    "Muv-Luv (Director's Cut)",
  );
});
