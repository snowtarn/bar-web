import assert from "node:assert/strict";
import { test } from "node:test";
import { moveCamera } from "./move-camera.mjs";

function fakeViewer() {
  const viewer = {
    camera: { target: [0, 0, 0], distance: 1, yaw: 0.5, pitch: 1 },
    moved: 0,
    groundHeight: () => 70,
    cameraMoved: () => viewer.moved++,
  };
  return viewer;
}

test("the camera looks at the ground of the place given, and the viewer is told", () => {
  const viewer = fakeViewer();
  moveCamera(viewer, { x: 100, z: 200, distance: 900 });
  assert.deepEqual(viewer.camera, { target: [100, 70, 200], distance: 900, yaw: 0.5, pitch: 1 });
  assert.equal(viewer.moved, 1);
});

test("a pitch out of range is held in it", () => {
  const viewer = fakeViewer();
  moveCamera(viewer, { x: 0, z: 0, distance: 900, yaw: 0, pitch: 3 });
  assert.equal(viewer.camera.pitch, 1.5);
});
