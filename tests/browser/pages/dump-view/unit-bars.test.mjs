import assert from "node:assert/strict";
import { test } from "node:test";
import { unitBars } from "./unit-bars.mjs";

test("the units take turns: one bar each, then all of them, then none", () => {
  const bars = unitBars([1, 2, 3, 4, 5, 6], 1000);
  const count = (id) => bars.filter((bar) => bar.id === id).length;
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(count), [1, 1, 1, 1, 4, 0]);
});
