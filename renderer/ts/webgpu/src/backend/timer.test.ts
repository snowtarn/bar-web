import assert from "node:assert/strict";
import { test } from "node:test";
import { frameDurations } from "./timer.ts";

const stamps = (...ns: number[]) => BigUint64Array.from(ns.map(BigInt));

test("a pass's time is its end minus its beginning, in ms", () => {
  assert.deepEqual([...frameDurations(stamps(1_000_000, 3_500_000), [1])], [2.5]);
});

test("a frame of two passes takes the sum of their times", () => {
  const durations = frameDurations(stamps(0, 1_000_000, 5_000_000, 7_000_000), [2]);
  assert.deepEqual([...durations], [3]);
});

test("frames with a pair the driver left unfilled are left out", () => {
  const durations = frameDurations(stamps(0, 0, 5_000_000, 6_000_000, 9, 3), [1, 1, 1]);
  assert.deepEqual([...durations], [1]);
});

test("only the frames timed are read", () => {
  assert.equal(frameDurations(stamps(0, 1_000_000, 0, 2_000_000), [1]).length, 1);
});
