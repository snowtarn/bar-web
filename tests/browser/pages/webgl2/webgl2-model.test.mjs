import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_PASSES, classesAgree, passesOf, sameCamera } from "./webgl2-model.mjs";

const picture = (pixels) => ({
  data: Uint8Array.from(pixels.flat()),
  width: pixels.length,
  height: 1,
});

test("no passes named is every pass; none is none", () => {
  assert.equal(passesOf(null).size, ALL_PASSES.length);
  assert.equal(passesOf("all").size, ALL_PASSES.length);
  assert.equal(passesOf("none").size, 0);
});

test("passes are named with dashes, and an unknown one is refused", () => {
  assert.deepEqual([...passesOf("icons-shots")], ["icons", "shots"]);
  assert.throws(() => passesOf("icons-trees"), /unknown passes: trees/);
});

test("class pictures differ where class or team differ, counted by class pair", () => {
  const a = picture([
    [1, 0, 0, 255],
    [5, 2, 0, 255],
    [5, 2, 0, 255],
    [9, 0, 0, 255],
  ]);
  const b = picture([
    [1, 0, 9, 255],
    [5, 3, 0, 255],
    [4, 2, 0, 255],
    [9, 0, 0, 255],
  ]);
  assert.deepEqual(classesAgree(a, b), { differingShare: 0.5, differing: { "5/5": 1, "5/4": 1 } });
});

test("a camera is copied target, angles and distance", () => {
  const from = { target: Float32Array.of(1, 2, 3), yaw: 0.5, pitch: 0.7, distance: 90 };
  const to = { target: new Float32Array(3), yaw: 0, pitch: 0, distance: 1 };
  sameCamera(from, to);
  assert.deepEqual(to, { target: Float32Array.of(1, 2, 3), yaw: 0.5, pitch: 0.7, distance: 90 });
});
