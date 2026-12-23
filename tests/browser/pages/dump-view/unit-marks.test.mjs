import assert from "node:assert/strict";
import { test } from "node:test";
import { unitMarks } from "./unit-marks.mjs";

test("the units take turns: a mark each, then four together, then none", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const marks = unitMarks(ids);
  const counts = ids.map((id) => marks.filter((mark) => mark.id === id).length);
  assert.deepEqual(counts, [1, 1, 1, 1, 1, 1, 1, 4, 0]);
});
