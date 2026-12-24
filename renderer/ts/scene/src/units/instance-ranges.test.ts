import assert from "node:assert/strict";
import { test } from "node:test";
import { makeRanges, markPartly } from "./instance-ranges.ts";

test("ranges follow the counted keys in order, and each count becomes its key's first slot", () => {
  const counts = Uint32Array.from([2, 0, 3, 1]);
  const into = { ranges: new Uint32Array(12), rangeCount: 0 };
  assert.equal(makeRanges(into, counts, 10), 6);
  assert.equal(into.rangeCount, 3);
  assert.deepEqual([...into.ranges.subarray(0, 9)], [10, 0, 2, 12, 2, 3, 13, 5, 1]);
  assert.deepEqual([...counts], [0, 0, 2, 5]);
});

test("with levels of detail each key's level in use is a range of its own", () => {
  const counts = Uint32Array.from([0, 2, 1, 0, 0, 0, 0, 0, 4]); // three keys of three levels
  const into = { ranges: new Uint32Array(27), rangeCount: 0, levels: new Uint8Array(9) };
  assert.equal(makeRanges(into, counts, 10, 5, 3), 12);
  assert.deepEqual([...into.ranges.subarray(0, 9)], [10, 5, 2, 10, 7, 1, 12, 8, 4]);
  assert.deepEqual([...into.levels.subarray(0, into.rangeCount)], [1, 2, 2]);
});

test("a range is marked partly shown by its key and level", () => {
  const into = {
    ranges: Uint32Array.of(0, 0, 1, 2, 1, 1, 2, 2, 1),
    rangeCount: 3,
    levels: Uint8Array.of(1, 0, 1),
    partly: new Uint8Array(3),
  };
  markPartly(into, Uint8Array.of(0, 1, 0, 0, 0, 1), 2);
  assert.deepEqual([...into.partly], [1, 0, 1]);
});
