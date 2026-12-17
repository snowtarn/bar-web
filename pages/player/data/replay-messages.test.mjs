import assert from "node:assert/strict";
import { test } from "node:test";
import { demoBytes } from "../../../tests/fixtures/player/replay-files.mjs";
import { CAMERA_KEYS, replayMessages, unpackF14, unpackValues } from "./replay-messages.mjs";

const SPRING = 2; // camera id of the spring controller

const frame = () => new Uint8Array([2]);

function chat(from, dest, text) {
  const body = new TextEncoder().encode(text);
  return new Uint8Array([7, body.length + 5, from, dest, ...body, 0]);
}

// CustomPackF14 for values that are whole multiples of a power of two (exact in 6 mantissa bits).
function packF14(value) {
  if (value === 0) return 64;
  const sign = value < 0 ? 8192 : 0;
  const exponent = Math.floor(Math.log2(Math.abs(value)));
  const mantissa = Math.round((Math.abs(value) / 2 ** exponent - 1) * 64);
  return sign + (exponent + 64) * 64 + mantissa;
}

function packBits(codes) {
  const bytes = new Uint8Array(Math.ceil((codes.length * 14) / 8));
  let bit = 0;
  for (const code of codes)
    for (let i = 13; i >= 0; i--, bit++) if ((code >> i) & 1) bytes[bit >> 3] |= 0x80 >> (bit & 7);
  return bytes;
}

function cameraMessage(player, mode, state) {
  const codes = CAMERA_KEYS[mode].map((k) => packF14(state[k] ?? 0));
  return rulesMessage(player, new Uint8Array([0x3d, 0x41, 0x42, mode + 1, ...packBits(codes)]));
}

const demo = (payloads) => demoBytes({ script: "[GAME]\n{\n}\n", payloads });

test("14-bit floats decode as BAR packs them", () => {
  assert.equal(unpackF14(64), 0);
  assert.equal(unpackF14(packF14(1)), 1);
  assert.equal(unpackF14(packF14(-1536)), -1536);
  assert.equal(unpackF14(packF14(0.5)), 0.5);
  assert.equal(unpackF14(0), null);
});

test("a bit stream with non-zero padding or the wrong length is refused", () => {
  const good = packBits([packF14(2)]);
  assert.deepEqual(unpackValues(good, 1), [2]);
  assert.equal(unpackValues(new Uint8Array([...good, 0]), 1), null);
  const padded = good.slice();
  padded[1] |= 1;
  assert.equal(unpackValues(padded, 1), null);
});

test("chat lines carry their frame, sender, channel and text", () => {
  const bytes = demo([frame(), frame(), chat(1, 254, "gl hf"), frame(), chat(0, 252, "rush")]);
  assert.deepEqual(replayMessages(bytes).chat, [
    { frame: 2, player: 1, to: "all", text: "gl hf" },
    { frame: 3, player: 0, to: "allies", text: "rush" },
  ]);
});

test("a spring camera's state is decoded with its keys", () => {
  const state = { dist: 2048, px: 1024, pz: 512, dy: -1, fov: 32 };
  const bytes = demo([frame(), cameraMessage(3, SPRING, state)]);
  const [c] = replayMessages(bytes).cameras;
  assert.equal(c.frame, 1);
  assert.equal(c.player, 3);
  assert.equal(c.mode, "spring");
  assert.deepEqual(
    { dist: c.state.dist, px: c.state.px, pz: c.state.pz, dy: c.state.dy },
    { dist: 2048, px: 1024, pz: 512, dy: -1 },
  );
});

// A rules message (NETMSG_LUAMSG, script 100) from `player` with this payload.
function rulesMessage(player, payload) {
  const packet = new Uint8Array(7 + payload.length);
  const view = new DataView(packet.buffer);
  packet[0] = 50;
  view.setUint16(1, packet.length, true);
  packet[3] = player;
  view.setUint16(4, 100, true);
  packet.set(payload, 7);
  return packet;
}

// BAR's cursor broadcast: "£", validation, click byte "0", u16 x, u16 z.
function cursorMessage(player, x, z) {
  const payload = new Uint8Array([0xc2, 0xa3, 0x41, 0x42, 0x30, 0, 0, 0, 0]);
  const view = new DataView(payload.buffer);
  view.setUint16(5, x & 0xffff, true);
  view.setUint16(7, z & 0xffff, true);
  return rulesMessage(player, payload);
}

// NETMSG_COMMAND: player, command, timeout, options, params.
function commandMessage(player, command, params) {
  const packet = new Uint8Array(17 + 4 * params.length);
  const view = new DataView(packet.buffer);
  packet[0] = 11;
  view.setUint16(1, packet.length, true);
  packet[3] = player;
  view.setInt32(4, command, true);
  view.setUint32(13, params.length, true);
  params.forEach((p, i) => {
    view.setFloat32(17 + 4 * i, p, true);
  });
  return packet;
}

// NETMSG_MAPDRAW, a point: size, player, action 0, x, z, from Lua, label.
function markMessage(player, x, z, label) {
  const text = new TextEncoder().encode(label);
  const packet = new Uint8Array(14 + text.length);
  const view = new DataView(packet.buffer);
  packet.set([32, packet.length, player, 0]);
  view.setInt32(4, x, true);
  view.setInt32(8, z, true);
  packet.set(text, 13);
  return packet;
}

test("other Lua messages and a camera stop are skipped", () => {
  const stop = new Uint8Array([50, 8, 0, 0, 100, 0, 0, 0x3d]);
  const shortCursor = new Uint8Array([50, 9, 0, 0, 100, 0, 0, 0xc2, 0xa3]);
  const m = replayMessages(demo([stop, shortCursor]));
  assert.deepEqual([m.chat, m.cameras, m.cursors], [[], [], []]);
});

test("cursors are kept flat as frame, player, x, z; a wrapped coordinate is negative", () => {
  const bytes = demo([frame(), cursorMessage(2, 1500, 700), frame(), cursorMessage(5, -62, 4000)]);
  assert.deepEqual(replayMessages(bytes).cursors, [1, 2, 1500, 700, 2, 5, -62, 4000]);
});

test("orders with a place are kept; orders on a unit are not", () => {
  const bytes = demo([
    frame(),
    commandMessage(1, 10, [256, 30, 512]),
    commandMessage(1, 20, [4321]), // attack a unit: no place
    commandMessage(3, -249, [64, 0, 96, 1]), // build, facing
  ]);
  assert.deepEqual(replayMessages(bytes).commands, [
    { frame: 1, player: 1, command: 10, x: 256, z: 512 },
    { frame: 1, player: 3, command: -249, x: 64, z: 96 },
  ]);
});

test("map points are kept with their label", () => {
  const bytes = demo([frame(), markMessage(4, 100, 200, "here")]);
  assert.deepEqual(replayMessages(bytes).marks, [
    { frame: 1, player: 4, x: 100, z: 200, label: "here" },
  ]);
});
