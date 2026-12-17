import assert from "node:assert/strict";
import { test } from "node:test";
import type { StreamFrame } from "../format/chunk.ts";
import { packetBytes, packetWords, packFrame, unpackFrame } from "./frame-packet.ts";
import { FramePool, MAX_POOLED_BYTES } from "./frame-pool.ts";

const frame: StreamFrame = {
  frame: 1234,
  unitCount: 2,
  units: Uint32Array.from({ length: 16 }, (_, i) => i),
  pieces: [
    {
      id: 3,
      countDef: 2 | (5 << 16),
      entryFrame: 1200,
      records: Uint32Array.of(1, 2, 3, 4, 5, 6, 7, 8),
    },
  ],
  projectileHeader: [4, 1, 0],
  projectiles: [{ slot: 2, words: Uint32Array.from({ length: 16 }, (_, i) => 100 + i) }],
  events: Uint32Array.from({ length: 24 }, (_, i) => 200 + i),
  featureHeader: [7, 9],
  features: [{ slot: 5, words: Uint32Array.from({ length: 8 }, (_, i) => 300 + i) }],
  regions: [{ region: 1, words: Uint32Array.of(9, 8, 7) }],
};
const tables = [{ frame: 1234, table: 2, record: 6, bytes: Uint8Array.of(1, 2, 3, 4, 5) }];
const plain = (x: unknown) =>
  JSON.parse(
    JSON.stringify(x, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v)),
  );

test("a frame and its table changes come back from a packet", () => {
  const buffer = new ArrayBuffer(packetWords(frame, tables) * 4 + 100);
  packFrame(buffer, frame, tables);
  assert.equal(packetBytes(buffer), packetWords(frame, tables) * 4);
  const p = unpackFrame(buffer);
  assert.deepEqual(plain(p.frame), plain(frame));
  assert.deepEqual(plain(p.tables), plain(tables));
});

test("a frame without a feature header or units comes back so", () => {
  const empty = { ...frame, unitCount: 0, units: new Uint32Array(0), featureHeader: null };
  const buffer = new ArrayBuffer(packetWords(empty, []) * 4);
  packFrame(buffer, empty, []);
  assert.equal(unpackFrame(buffer).frame.featureHeader, null);
  assert.equal(unpackFrame(buffer).frame.units.length, 0);
});

test("the pool gives back the smallest buffer that fits and keeps a bounded amount", () => {
  const pool = new FramePool();
  const a = pool.take(100);
  const b = pool.take(200_000);
  pool.give(b);
  pool.give(a);
  assert.equal(pool.take(10), a);
  assert.equal(pool.take(150_000), b);
  assert.equal(pool.made, 2);
  pool.give(new ArrayBuffer(MAX_POOLED_BYTES + 1));
  assert.equal(pool.pooledBytes, 0);
});

test("a full pool drops small buffers for a larger one, and a frame finds a buffer of another size", () => {
  const pool = new FramePool();
  for (let i = 0; i < 8; i++) pool.give(new ArrayBuffer(1 << 20)); // fills the pool
  const small = pool.take(100); // a buffer of the smallest class
  pool.give(small);
  assert.equal(pool.pooledBytes, 7 * (1 << 20) + small.byteLength);
  const big = new ArrayBuffer(MAX_POOLED_BYTES);
  pool.give(big);
  assert.equal(pool.pooledBytes, MAX_POOLED_BYTES);
  assert.equal(pool.take(MAX_POOLED_BYTES), big);
  assert.equal(new FramePool().take(20_000).byteLength, 1 << 15);
});
