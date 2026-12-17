import assert from "node:assert/strict";
import { test } from "node:test";
import { makeRanges } from "./instance-ranges.ts";

test("ranges follow the counted keys in order, and each count becomes its key's first slot", () => {
  const counts = Uint32Array.from([2, 0, 3, 1]);
  const into = { ranges: new Uint32Array(12), rangeCount: 0 };
  assert.equal(makeRanges(into, counts, 10), 6);
  assert.equal(into.rangeCount, 3);
  assert.deepEqual([...into.ranges.subarray(0, 9)], [10, 0, 2, 12, 2, 3, 13, 5, 1]);
  assert.deepEqual([...counts], [0, 0, 2, 5]);
});
