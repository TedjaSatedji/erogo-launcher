import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { PlaytimeTracker, matchesProcessName, sanitizePlaytimeSeconds, parsePlaytimeInput, localDateKey, recordDailyPlaytime, matchRunningGames } = require("../dist-electron/playtime.js");
const { mergeStore, hasUserMetadata } = require("../dist-electron/store.js");

test("playtimeSeconds survives a rescan via mergeStore", () => {
  const previous = [{ id: "g1", folder: "Game One", playtimeSeconds: 3720 }];
  const fresh = [{ id: "g1", folder: "Game One" }];
  const merged = mergeStore(fresh, previous);
  assert.equal(merged[0].playtimeSeconds, 3720);
});

test("matchesProcessName handles case and 25-char tasklist truncation", () => {
  const running = new Set(["game.exe", "verylonggametitlename1234"]);
  assert.equal(matchesProcessName(running, "Game.exe"), true);
  assert.equal(matchesProcessName(running, "VeryLongGameTitleName123456.exe"), true);
  assert.equal(matchesProcessName(running, "other.exe"), false);
});

test("direct child launch flushes periodically and on exit", async () => {
  let now = 1_000_000;
  const flushes = [];
  const child = new EventEmitter();

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    now: () => now,
    flushIntervalMs: 30_000,
    stubThresholdMs: 5_000,
    pollIntervalMs: 60_000,
  });

  tracker.track("g1", "C:\\Games\\VN\\Game.exe", child);
  assert.equal(tracker.activeCount(), 1);

  now += 35_000;
  await tracker.tick();
  assert.deepEqual(flushes, [{ id: "g1", sec: 35 }]);

  now += 12_000;
  child.emit("exit", 0);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, [
    { id: "g1", sec: 35 },
    { id: "g1", sec: 12 },
  ]);
  await tracker.flushAll();
});

test("stub child that exits quickly falls back to process polling", async () => {
  let now = 1_000_000;
  let running = new Set(["realgame.exe"]);
  const flushes = [];
  const child = new EventEmitter();

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    listProcesses: async () => running,
    now: () => now,
    graceMs: 20_000,
    stubThresholdMs: 5_000,
    pollIntervalMs: 60_000,
  });

  tracker.track("g1", "C:\\Games\\VN\\RealGame.exe", child);
  now += 1_000;
  child.emit("exit", 0);
  assert.equal(tracker.activeCount(), 1);

  await tracker.tick();
  assert.equal(tracker.activeCount(), 1);

  now += 25_000;
  running = new Set();
  await tracker.tick();

  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, [{ id: "g1", sec: 26 }]);
});

test("poll mode (Locale Emulator) waits for grace, ignores null errors, and flushes on exit", async () => {
  let now = 2_000_000;
  let running = new Set();
  const flushes = [];

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    listProcesses: async () => running,
    now: () => now,
    graceMs: 20_000,
    flushIntervalMs: 30_000,
    pollIntervalMs: 60_000,
  });

  tracker.track("g2", "C:\\Games\\VN\\BGI.exe");

  // Still in grace period before process appears
  now += 5_000;
  await tracker.tick();
  assert.equal(tracker.activeCount(), 1);

  // Process appears
  running = new Set(["bgi.exe"]);
  now += 5_000;
  await tracker.tick();
  assert.equal(tracker.activeCount(), 1);

  // Transient tasklist failure must not end the session
  running = null;
  now += 10_000;
  await tracker.tick();
  assert.equal(tracker.activeCount(), 1);

  // Process exits
  running = new Set();
  now += 22_000;
  await tracker.tick();
  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, [{ id: "g2", sec: 42 }]);
});

test("poll mode drops session with 0s if process never starts within grace period", async () => {
  let now = 3_000_000;
  const flushes = [];

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    listProcesses: async () => new Set(),
    now: () => now,
    graceMs: 15_000,
    pollIntervalMs: 60_000,
  });

  tracker.track("g3", "C:\\Games\\VN\\Broken.exe");
  now += 16_000;
  await tracker.tick();

  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, []);
});

test("flushAll flushes active sessions on quit", async () => {
  let now = 4_000_000;
  const flushes = [];
  const child = new EventEmitter();

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    now: () => now,
    pollIntervalMs: 60_000,
  });

  tracker.track("g4", "C:\\Games\\VN\\Game.exe", child);
  now += 90_000;
  await tracker.flushAll();

  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, [{ id: "g4", sec: 90 }]);
});

test("onChange and activeSessions report active games on start and exit", async () => {
  let now = 5_000_000;
  const changes = [];
  const child = new EventEmitter();

  const tracker = new PlaytimeTracker({
    onFlush: () => {},
    onChange: (active) => changes.push(active),
    now: () => now,
    stubThresholdMs: 5_000,
    pollIntervalMs: 60_000,
  });

  tracker.track("g5", "C:\\Games\\VN\\Game.exe", child);
  assert.deepEqual(tracker.activeSessions(), { g5: 5_000_000 });
  assert.deepEqual(changes, [{ g5: 5_000_000 }]);

  now += 10_000;
  child.emit("exit", 0);
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(tracker.activeSessions(), {});
  assert.deepEqual(changes, [{ g5: 5_000_000 }, {}]);
});

test("status, personalRating, notes, and savePath survive mergeStore", () => {
  const previous = [
    {
      id: "g6",
      folder: "Game Six",
      status: "completed",
      personalRating: 9,
      ageRating: "18+",
      notes: "Great true route",
      savePath: "C:\\Saves\\GameSix",
    },
  ];
  const merged = mergeStore([{ id: "g6", folder: "Game Six" }], previous);
  assert.equal(merged[0].status, "completed");
  assert.equal(merged[0].personalRating, 9);
  assert.equal(merged[0].ageRating, "18+");
  assert.equal(merged[0].notes, "Great true route");
  assert.equal(merged[0].savePath, "C:\\Saves\\GameSix");
});

test("concurrent saveStore calls serialize without ENOENT", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { saveStore } = require("../dist-electron/store.js");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-race-"));
  const file = path.join(dir, "library.json");
  try {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        saveStore(file, { settings: { libraryRoots: [], backgroundOpacity: 10 + i }, games: [] }),
      ),
    );
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(saved.settings.backgroundOpacity, 29);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("custom-picked exe survives a rescan while scan-derived exe follows scan", () => {
  const customOld = [
    {
      id: "subahibi",
      folder: "Subarashiki Hibi",
      exe: "C:\\Games\\Subahibi\\BGI.exe",
      workdir: "C:\\Games\\Subahibi",
      exeSource: "custom",
    },
    {
      id: "other",
      folder: "Other",
      exe: "C:\\Games\\Other\\old.exe",
      workdir: "C:\\Games\\Other",
    },
  ];
  const fresh = [
    {
      id: "subahibi",
      folder: "Subarashiki Hibi",
      exe: "C:\\Games\\Subahibi\\Subahibi.exe",
      workdir: "C:\\Games\\Subahibi",
    },
    {
      id: "other",
      folder: "Other",
      exe: "C:\\Games\\Other\\new.exe",
      workdir: "C:\\Games\\Other",
    },
  ];
  const merged = mergeStore(fresh, customOld);
  assert.equal(merged[0].exe, "C:\\Games\\Subahibi\\BGI.exe");
  assert.equal(merged[0].exeSource, "custom");
  assert.equal(merged[1].exe, "C:\\Games\\Other\\new.exe");
});

test("sanitizePlaytimeSeconds normalizes valid numbers and rejects invalid inputs", () => {
  assert.equal(sanitizePlaytimeSeconds(0), 0);
  assert.equal(sanitizePlaytimeSeconds(3600), 3600);
  assert.equal(sanitizePlaytimeSeconds(90.6), 91);
  assert.equal(sanitizePlaytimeSeconds(-120), 0);
  assert.equal(sanitizePlaytimeSeconds(NaN), null);
  assert.equal(sanitizePlaytimeSeconds(Infinity), null);
  assert.equal(sanitizePlaytimeSeconds("100"), null);
  assert.equal(sanitizePlaytimeSeconds(null), null);
  assert.equal(sanitizePlaytimeSeconds(undefined), null);
});

test("parsePlaytimeInput parses hours, minutes, colon, and decimal formats", () => {
  assert.equal(parsePlaytimeInput("12h 30m"), 45000);
  assert.equal(parsePlaytimeInput("6h"), 21600);
  assert.equal(parsePlaytimeInput("45m"), 2700);
  assert.equal(parsePlaytimeInput("12:30"), 45000);
  assert.equal(parsePlaytimeInput("1.5h"), 5400);
  assert.equal(parsePlaytimeInput("2.5"), 9000);
  assert.equal(parsePlaytimeInput("0"), 0);
  assert.equal(parsePlaytimeInput("12:60"), null);
  assert.equal(parsePlaytimeInput("abc"), null);
  assert.equal(parsePlaytimeInput(""), null);
});

test("localDateKey formats local calendar dates with zero-padding", () => {
  const jan5 = new Date(2026, 0, 5, 23, 45, 0).getTime();
  const dec12 = new Date(2026, 11, 12, 0, 5, 0).getTime();
  assert.equal(localDateKey(jan5), "2026-01-05");
  assert.equal(localDateKey(dec12), "2026-12-12");
});

test("recordDailyPlaytime accumulates by local day and ignores invalid deltas", () => {
  const game = {};
  const day1 = new Date(2026, 4, 10, 14, 0, 0).getTime();
  const day1Later = new Date(2026, 4, 10, 22, 30, 0).getTime();
  const day2 = new Date(2026, 4, 11, 9, 0, 0).getTime();

  recordDailyPlaytime(game, 120, day1);
  recordDailyPlaytime(game, 45, day1Later);
  recordDailyPlaytime(game, 300, day2);
  recordDailyPlaytime(game, 0, day2);
  recordDailyPlaytime(game, -10, day2);
  recordDailyPlaytime(game, NaN, day2);

  assert.deepEqual(game.dailyPlaytime, {
    "2026-05-10": 165,
    "2026-05-11": 300,
  });
});

test("dailyPlaytime survives mergeStore and counts as user metadata", () => {
  const previous = [
    { id: "g7", folder: "Game Seven", dailyPlaytime: { "2026-05-10": 600 } },
  ];
  const merged = mergeStore([{ id: "g7", folder: "Game Seven" }], previous);
  assert.deepEqual(merged[0].dailyPlaytime, { "2026-05-10": 600 });
  assert.equal(hasUserMetadata({ id: "g7", folder: "Game Seven", dailyPlaytime: { "2026-05-10": 600 } }), true);
  assert.equal(hasUserMetadata({ id: "g8", folder: "Empty", dailyPlaytime: {} }), false);
});

test("matchRunningGames matches exact exe paths, unique workdir exes, and ignores junk or shared dirs", () => {
  const games = [
    { id: "g1", exe: "C:\\Games\\Daito\\BGI.exe", workdir: "C:\\Games\\Daito" },
    { id: "g2", exe: "C:\\Games\\Subahibi\\Launch.exe", workdir: "C:\\Games\\Subahibi" },
    { id: "g3", exe: "C:\\Games\\Flat\\GameA.exe", workdir: "C:\\Games\\Flat" },
    { id: "g4", exe: "C:\\Games\\Flat\\GameB.exe", workdir: "C:\\Games\\Flat" },
    { id: "g5", exe: "C:\\Games\\Hidden\\Game.exe", workdir: "C:\\Games\\Hidden", hidden: true },
  ];

  const running = new Set([
    "c:\\games\\daito\\bgi.exe",
    "c:\\games\\subahibi\\config.exe",
    "c:\\games\\subahibi\\realgame.exe",
    "c:\\games\\flat\\other.exe",
    "c:\\games\\hidden\\game.exe",
  ]);

  const matches = matchRunningGames(running, games);
  assert.deepEqual(matches, [
    { gameId: "g1", exePath: "C:\\Games\\Daito\\BGI.exe" },
    { gameId: "g2", exePath: "c:\\games\\subahibi\\realgame.exe" },
  ]);
});

test("PlaytimeTracker.attachExternal tracks an already-running game and flushes on exit", async () => {
  let now = 6_000_000;
  let running = new Set(["bgi.exe"]);
  const flushes = [];
  const changes = [];

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    onChange: (active) => changes.push(active),
    listProcesses: async () => running,
    now: () => now,
    flushIntervalMs: 30_000,
    pollIntervalMs: 60_000,
  });

  assert.equal(tracker.attachExternal("g1", "C:\\Games\\Daito\\BGI.exe"), true);
  assert.equal(tracker.attachExternal("g1", "C:\\Games\\Daito\\BGI.exe"), false);
  assert.equal(tracker.activeCount(), 1);
  assert.deepEqual(changes, [{ g1: 6_000_000 }]);

  now += 45_000;
  await tracker.tick();
  assert.deepEqual(flushes, [{ id: "g1", sec: 45 }]);

  now += 15_000;
  running = new Set();
  await tracker.tick();
  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, [
    { id: "g1", sec: 45 },
    { id: "g1", sec: 15 },
  ]);
});

test("PlaytimeTracker.stop terminates the process, flushes playtime, and clears session", async () => {
  let now = 7_000_000;
  const flushes = [];
  const changes = [];
  const terminated = [];

  const tracker = new PlaytimeTracker({
    onFlush: (id, sec) => flushes.push({ id, sec }),
    onChange: (active) => changes.push(active),
    terminateProcess: async (info) => {
      terminated.push(info);
      return true;
    },
    now: () => now,
    pollIntervalMs: 60_000,
  });

  assert.deepEqual(await tracker.stop("missing"), { ok: false, error: "Game is not running" });

  tracker.attachExternal("g1", "C:\\Games\\Daito\\BGI.exe");
  now += 32_000;
  const res = await tracker.stop("g1");

  assert.deepEqual(res, { ok: true });
  assert.deepEqual(terminated, [
    { exePath: "c:\\games\\daito\\bgi.exe", exeName: "BGI.exe", pid: undefined },
  ]);
  assert.equal(tracker.activeCount(), 0);
  assert.deepEqual(flushes, [{ id: "g1", sec: 32 }]);
  assert.deepEqual(changes, [{ g1: 7_000_000 }, {}]);
});
