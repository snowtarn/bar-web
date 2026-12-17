import assert from "node:assert/strict";
import { test } from "node:test";
import { grown, grownSlots, limitOf, MIN_SLOTS } from "./growth.ts";

test("room that is enough is kept as it is", () => {
  const array = new Float32Array(MIN_SLOTS * 4);
  assert.equal(grown(array, MIN_SLOTS, 4), array);
});

test("an array that is too small is replaced by a copy with room for the need, doubled", () => {
  const array = new Uint32Array(MIN_SLOTS).fill(7);
  const larger = grown(array, MIN_SLOTS + 1);
  assert.equal(larger.length, 2 * MIN_SLOTS);
  assert.deepEqual([...larger.subarray(0, MIN_SLOTS)], [...array]);
  assert.equal(larger[MIN_SLOTS], 0);
});

test("the new tail takes the fill value and the old part keeps its values", () => {
  const larger = grown(new Int32Array(MIN_SLOTS).fill(5), 3 * MIN_SLOTS, 1, -1);
  assert.equal(larger.length, 4 * MIN_SLOTS);
  assert.equal(larger[MIN_SLOTS - 1], 5);
  assert.equal(larger[MIN_SLOTS], -1);
});

test("slots hold several elements each", () => {
  const larger = grown(new Float32Array(10 * 3), 11, 3);
  assert.equal(larger.length, MIN_SLOTS * 3);
});

test("a long game reallocates a handful of times", () => {
  let slots = 0;
  let steps = 0;
  for (let needed = 1; needed <= 32_000; needed++) {
    const next = grownSlots(slots, needed);
    if (next !== slots) steps++;
    slots = Math.max(slots, next);
  }
  assert.ok(steps <= 8, `${steps} steps`);
});

test("the limit is one above the largest id of the first count", () => {
  assert.equal(limitOf(Uint32Array.of(3, 9, 4, 100), 3), 10);
  assert.equal(limitOf(Uint32Array.of(3), 0), 0);
});
