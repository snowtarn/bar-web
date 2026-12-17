import assert from "node:assert/strict";
import { test } from "node:test";
import { type Ahead, heaviest, needRate, sustainableSpeed, waitNeeded } from "./look-ahead.ts";

// Chunks of 240 frames (8 s) from frame 0, with `missing` bytes each still to fetch.
const chunks = (bytes: number[], missing = bytes): Ahead[] =>
  bytes.map((b, k) => ({
    firstFrame: k * 240,
    frames: 240,
    bytes: b,
    missing: missing[k] ?? 0,
  }));
const link = (bytesPerSecond: number, latencySeconds = 0) => ({ bytesPerSecond, latencySeconds });

test("a link that keeps up needs no wait", () => {
  assert.equal(waitNeeded(chunks([1000, 1000], [0, 1000]), 0, 30, 1, link(1000)), 0);
});

test("a chunk that would arrive late asks for the wait that makes it in time", () => {
  // chunk 1 is played at 8 s; 16,000 bytes at 1,000 B/s arrive at 16 s
  assert.equal(waitNeeded(chunks([0, 16_000], [0, 16_000]), 0, 30, 1, link(1000)), 8);
});

test("a heavy stretch further on is seen early", () => {
  const ahead = chunks([1000, 1000, 1000, 40_000], [0, 1000, 1000, 40_000]);
  assert.equal(waitNeeded(ahead, 0, 30, 1, link(1000)), 42 - 24);
});

test("at twice the speed chunks are played sooner", () => {
  const ahead = chunks([0, 8000], [0, 8000]);
  assert.equal(waitNeeded(ahead, 0, 30, 1, link(1000)), 0);
  assert.equal(waitNeeded(ahead, 0, 30, 2, link(1000)), 4);
});

test("each request adds a round trip", () => {
  assert.equal(waitNeeded(chunks([0, 0], [1000, 0]), 0, 30, 1, link(1000, 0.5)), 1.5);
});

test("the need rate is the bytes over the playing time", () => {
  assert.equal(needRate(chunks([8000, 8000]), 30, 1), 1000);
  assert.equal(needRate(chunks([8000, 8000]), 30, 2), 2000);
});

test("the heaviest chunk ahead is found", () => {
  assert.deepEqual(heaviest(chunks([800, 8000, 80]), 30), {
    firstFrame: 240,
    bytesPerSecond: 1000,
  });
});

test("the sustainable speed is the highest the link keeps up with", () => {
  assert.equal(sustainableSpeed(chunks([8000, 8000]), 30, 2500), 2);
  assert.equal(sustainableSpeed(chunks([8000, 8000]), 30, 100), null);
});
