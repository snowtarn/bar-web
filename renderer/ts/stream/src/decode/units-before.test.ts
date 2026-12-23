import assert from "node:assert/strict";
import { test } from "node:test";
import type { StreamFrame } from "../format/frame.ts";
import { openLocal } from "../testing/local-player.ts";
import { FIRST, recording } from "../testing/recording.ts";
import { UnitsBefore } from "./units-before.ts";

/** A frame with a unit at each of these heights, their ids from 0. */
function frameWith(frame: number, heights: number[]): StreamFrame {
  const units = new Uint32Array(heights.length * 8);
  const floats = new Float32Array(units.buffer);
  heights.forEach((y, id) => {
    units[id * 8] = id;
    floats[id * 8 + 3] = y;
  });
  return { frame, units, unitCount: heights.length } as StreamFrame;
}

function framesKept(from: number, target: number): number[] {
  const before = new UnitsBefore(target);
  for (let f = from; f <= target; f++) before.add(frameWith(f, []));
  return before.frames.map(({ frame }) => frame);
}

test("the first frame and every sixth before the target are kept, not the target", () => {
  assert.deepEqual(framesKept(100, 115), [100, 103, 109]);
});

test("frames too long ago for any foam are not", () => {
  assert.equal(framesKept(0, 1000)[0], 750);
});

test("only units near the water are kept", () => {
  const before = new UnitsBefore(6);
  before.add(frameWith(0, [-5, 100, 3]));
  const { unitCount, words } = before.frames[0] ?? assert.fail("no frame");
  assert.deepEqual([unitCount, words[0], words[8]], [2, 0, 2]);
});

test("a seek gives the player the units before it, once", async () => {
  const player = await openLocal(recording(12, 12));
  await player.seek(FIRST + 7, 0);
  const frames = player.takeUnitsBefore().map(({ frame }) => frame);
  assert.deepEqual(frames, [FIRST, FIRST + 1]);
  assert.deepEqual(player.takeUnitsBefore(), []);
});
