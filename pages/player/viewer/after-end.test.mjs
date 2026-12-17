import assert from "node:assert/strict";
import { test } from "node:test";
import { measuredAfterEnd, setupStep } from "./after-end.mjs";

const never = new Promise(() => {});
const later = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value));

test("waits for checks that finish after the replay ended", async () => {
  const result = await measuredAfterEnd(later(30, { checked: true }), { measured: {} }, 1);
  assert.deepEqual(result, { checked: true });
});

test("fails checks that never finish, keeping what they measured", async () => {
  const result = await measuredAfterEnd(never, { measured: { units: 7 } }, 0.02);
  assert.equal(result.units, 7);
  assert.match(result.error, /did not finish within 0.02 s after the replay ended/);
});

test("checks that never finish name the set-up step they stopped in", async () => {
  const measured = {};
  setupStep(measured, "map: blendNormals");
  const result = await measuredAfterEnd(never, { measured }, 0.02);
  assert.match(result.error, /\(set-up step: map: blendNormals\)$/);
});
