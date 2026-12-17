import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMERA_PATH, cameraFor } from "./camera-path.mjs";

const MAP = { width: 4096, height: 2048 };
const unitAt = (i) => [100 * i, 5, 200 * i];

test("map views are placed relative to the map's size", () => {
  const camera = cameraFor({ target: [0.5, 0.25], yaw: 1, pitch: 0.5, distance: 0.5 }, MAP, unitAt);
  assert.deepEqual(camera, { target: [2048, 0, 512], yaw: 1, pitch: 0.5, distance: 2048 });
});

test("unit views look at that unit from a fixed distance", () => {
  const camera = cameraFor({ unit: 2, yaw: 2, pitch: 0.8, distance: 400 }, MAP, unitAt);
  assert.deepEqual(camera, { target: [200, 5, 400], yaw: 2, pitch: 0.8, distance: 400 });
});

test("every view has a distinct name", () => {
  const names = CAMERA_PATH.map((v) => v.name);
  assert.equal(new Set(names).size, names.length);
});
