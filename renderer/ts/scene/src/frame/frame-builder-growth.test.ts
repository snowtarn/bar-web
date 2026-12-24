// The frame builder's arrays start small and grow with the game: a builder with
// room for a few units draws the dump (128 units, 14 projectiles, and ids
// spread over the whole id range) as a builder with room for everything.
import assert from "node:assert/strict";
import { test } from "node:test";
import { allocatedBy, bytesPerCall, FRAME_CALLS } from "../testing/alloc-meter.ts";
import { dumpBuilder, mapCamera, SIZE } from "../testing/dump.ts";
import { INSTANCE_FLOATS } from "../units/unit-batches.ts";
import type { FrameBuilder } from "./frame-builder.ts";
import { MIN_SLOTS } from "./growth.ts";

const NOW = 1000;
const FULL = 32_768;

function built(slots?: number) {
  const b = dumpBuilder(slots);
  const frame = b.build(NOW, mapCamera(b), SIZE);
  return { b, frame };
}

// The first `count` floats of the instances in `array` (what is drawn), as numbers.
const drawn = (array: Float32Array, count: number, perInstance: number) => [
  ...array.subarray(0, count * perInstance),
];

test("a builder with little room draws the same instances as one with room for everything", () => {
  const small = built(16);
  const full = built(FULL);
  const [a, b] = [small.frame.units, full.frame.units];
  assert.equal(a.otherCount, b.otherCount);
  assert.equal(a.barCount, b.barCount);
  assert.deepEqual(drawn(a.others, a.otherCount, 12), drawn(b.others, b.otherCount, 12));
  assert.deepEqual(drawn(a.bars, a.barCount, 8), drawn(b.bars, b.barCount, 8));
  assert.deepEqual(
    drawn(small.frame.projectiles.data, small.frame.projectiles.slots, 12),
    drawn(full.frame.projectiles.data, full.frame.projectiles.slots, 12),
  );
});

test("the per-unit arrays reach the largest id, the per-frame arrays the frame's units", () => {
  const { b, frame } = built(16);
  assert.equal(b.mirror.team.length, FULL); // the dump's ids reach 31,940
  assert.equal(frame.units.others.length, MIN_SLOTS * INSTANCE_FLOATS); // 128 units, from 16
});

test("the second build of a frame does not grow anything", () => {
  const b = dumpBuilder(16);
  const camera = mapCamera(b);
  b.build(NOW, camera, SIZE);
  const rooms = roomOf(b);
  b.build(NOW + 16, camera, SIZE);
  assert.deepEqual(roomOf(b), rooms);
});

function roomOf(b: FrameBuilder) {
  return [
    b.units.others,
    b.units.bars,
    b.mirror.previous,
    b.frame.shadowShapes.data,
    b.minimap.dots,
    b.frame.projectiles.data,
  ];
}

test("growth is the only allocation: the first build allocates the room, the rest the budget", () => {
  const b = dumpBuilder(16);
  const camera = mapCamera(b);
  const growth = allocatedBy(() => b.build(NOW, camera, SIZE));
  const steady = bytesPerCall(() => b.build(NOW + 16, camera, SIZE), FRAME_CALLS, 200);
  assert.ok(growth > 100_000, `${growth} bytes for the first build`);
  assert.ok(steady < 200, `${steady} bytes per build afterwards`);
});
