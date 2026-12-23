import assert from "node:assert/strict";
import { test } from "node:test";
import { clearShift, focusClear } from "./clear-view.mjs";

const viewerAt = (distance) => ({
  camera: { target: [0, 0, 0], distance, fovY: Math.PI / 2, pitch: Math.PI / 2 },
  focus(x, y, z, half) {
    this.camera.target = [x, y, z];
    this.half = half;
  },
});

test("seen from straight above, the camera looks a quarter of the screen's height lower", () => {
  assert.ok(Math.abs(clearShift(viewerAt(100).camera) - 50) < 1e-9);
});

test("a tilted camera looks further on, as the ground is foreshortened", () => {
  const { camera } = viewerAt(100);
  assert.ok(clearShift({ ...camera, pitch: 1 }) > clearShift(camera));
});

test("a place is in the middle, and above BAR's panels on a phone held upright", () => {
  const [flat, upright] = [viewerAt(100), viewerAt(100)];
  focusClear(flat, [10, 5, 20], 100, false);
  focusClear(upright, [10, 5, 20], 100, true);
  assert.deepEqual([flat.camera.target, flat.half], [[10, 5, 20], 100]);
  assert.ok(Math.abs(upright.camera.target[2] - 70) < 1e-9);
  assert.ok(upright.half > 100);
});
