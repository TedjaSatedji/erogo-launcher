import assert from "node:assert/strict";
import net from "node:net";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const {
  OP_HANDSHAKE,
  OP_FRAME,
  OP_PING,
  OP_PONG,
  encodeFrame,
  decodeFrames,
  isValidClientId,
  buildDiscordActivity,
  DiscordRpcClient,
} = require("../dist-electron/discord.js");

test("encodeFrame and decodeFrames round-trip single, multi, and chunked buffers", () => {
  const f1 = encodeFrame(OP_HANDSHAKE, { v: 1, client_id: "123456789012345678" });
  const f2 = encodeFrame(OP_FRAME, { cmd: "SET_ACTIVITY", args: { pid: 1 } });
  const combined = Buffer.concat([f1, f2]);

  const split = 12;
  const first = decodeFrames(combined.subarray(0, split));
  assert.equal(first.frames.length, 0);

  const second = decodeFrames(Buffer.concat([first.rest, combined.subarray(split)]));
  assert.equal(second.frames.length, 2);
  assert.equal(second.rest.length, 0);
  assert.equal(second.frames[0].opcode, OP_HANDSHAKE);
  assert.deepEqual(second.frames[0].data, { v: 1, client_id: "123456789012345678" });
  assert.equal(second.frames[1].opcode, OP_FRAME);
  assert.deepEqual(second.frames[1].data, { cmd: "SET_ACTIVITY", args: { pid: 1 } });
});

test("isValidClientId validates 17-20 digit Discord snowflakes", () => {
  assert.equal(isValidClientId("123456789012345678"), true);
  assert.equal(isValidClientId(" 12345678901234567 "), true);
  assert.equal(isValidClientId("12345"), false);
  assert.equal(isValidClientId("abc123456789012345"), false);
  assert.equal(isValidClientId(""), false);
});

test("buildDiscordActivity builds normal, unmatched, clamped, and 18+ masked payloads", () => {
  const baseGame = {
    id: "g1",
    title: "Daitoshokan no Hitsujikai",
    exe: "C:\\Games\\Daito\\BGI.exe",
    workdir: "C:\\Games\\Daito",
    parentFolder: "HQ Eroge",
    category: "HQ Eroge",
    categorySource: "folder",
    folder: "Daito",
    rel: "HQ Eroge/Daito",
    vndbId: "v8158",
    ageRating: "18+",
    vndb: {
      title: "Daitoshokan no Hitsujikai",
      alttitle: null,
      coverUrl: "https://t.vndb.org/cv/58/8158.jpg",
      released: "2013-01-25",
      developer: "AUGUST",
      rating: 7.9,
      votecount: 2312,
      lengthMinutes: 2520,
      description: null,
      tags: [],
      ageRating: "18+",
      imageSexual: 0.9,
    },
  };

  // Masked 18+
  const masked = buildDiscordActivity(baseGame, 1_700_000_000_500, true);
  assert.deepEqual(masked, {
    details: "Playing a Visual Novel",
    timestamps: { start: 1_700_000_000 },
  });
  assert.equal(masked.assets, undefined);

  // Unmasked 18+
  const unmasked = buildDiscordActivity(baseGame, 1_700_000_000_500, false);
  assert.deepEqual(unmasked, {
    details: "Daitoshokan no Hitsujikai",
    state: "by AUGUST",
    timestamps: { start: 1_700_000_000 },
    assets: {
      large_image: "https://t.vndb.org/cv/58/8158.jpg",
      large_text: "Daitoshokan no Hitsujikai",
    },
    buttons: [{ label: "View on VNDB", url: "https://vndb.org/v8158" }],
  });

  // Non-https coverUrl is ignored
  const localCover = buildDiscordActivity(
    { ...baseGame, ageRating: null, vndb: { ...baseGame.vndb, coverUrl: "game-cover://g1", ageRating: null, imageSexual: 0 } },
    1_700_000_000_000,
    true,
  );
  assert.equal(localCover.assets, undefined);

  // Unmatched + long title clamping
  const longTitle = "A".repeat(150);
  const plain = buildDiscordActivity(
    { ...baseGame, title: longTitle, vndbId: null, vndb: null, ageRating: null },
    1_700_000_000_000,
    true,
  );
  assert.equal(plain.details.length, 128);
  assert.equal(plain.details.endsWith("…"), true);
  assert.equal(plain.state, undefined);
  assert.equal(plain.buttons, undefined);
});

test("DiscordRpcClient handshakes, sets activity, clears activity, and handles ping over named pipe", async () => {
  const pipe =
    process.platform === "win32"
      ? `\\\\.\\pipe\\erogo-test-rpc-${process.pid}-${Date.now()}`
      : `/tmp/erogo-test-rpc-${process.pid}-${Date.now()}.sock`;

  const received = [];
  let serverSocket = null;

  const server = net.createServer((sock) => {
    serverSocket = sock;
    let buf = Buffer.alloc(0);
    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const { frames, rest } = decodeFrames(buf);
      buf = rest;
      for (const f of frames) {
        received.push(f);
        if (f.opcode === OP_HANDSHAKE) {
          sock.write(encodeFrame(OP_FRAME, { cmd: "DISPATCH", evt: "READY", data: {} }));
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(pipe, resolve));

  const statuses = [];
  const client = new DiscordRpcClient({
    pipePaths: [pipe],
    retryIntervalMs: 500,
    onStatusChange: (s) => statuses.push(s),
  });

  try {
    client.setActivity({ details: "Muv-Luv", state: "by âge", timestamps: { start: 1700000000 } });
    client.configure({ enabled: true, clientId: "123456789012345678" });

    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (received.length >= 2) {
          clearInterval(check);
          resolve();
        }
      }, 15);
    });

    assert.equal(received[0].opcode, OP_HANDSHAKE);
    assert.equal(received[0].data.client_id, "123456789012345678");
    assert.equal(received[1].opcode, OP_FRAME);
    assert.equal(received[1].data.cmd, "SET_ACTIVITY");
    assert.equal(received[1].data.args.activity.details, "Muv-Luv");
    assert.equal(client.getStatus().state, "connected");

    // Ping -> Pong
    serverSocket.write(encodeFrame(OP_PING, { hello: 1 }));
    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (received.some((f) => f.opcode === OP_PONG)) {
          clearInterval(check);
          resolve();
        }
      }, 15);
    });

    // Clear activity
    client.setActivity(null);
    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (received.filter((f) => f.opcode === OP_FRAME).length >= 2) {
          clearInterval(check);
          resolve();
        }
      }, 15);
    });
    const lastSet = received.filter((f) => f.opcode === OP_FRAME).at(-1);
    assert.equal(lastSet.data.args.activity, undefined);
    assert.ok(statuses.some((s) => s.state === "connected"));
  } finally {
    client.destroy();
    serverSocket?.destroy();
    await new Promise((resolve) => server.close(() => resolve()));
  }
});
