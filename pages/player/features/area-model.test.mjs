import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandId } from "../../../renderer/ts/scene/dist/index.js";
import { areaColour, areaParams, circlePoints, minimapArea } from "./area-model.mjs";

test("an area is centred on the press, its radius along the ground to the pointer", () => {
  assert.deepEqual(areaParams([100, 20, 200], [130, 90, 240]), [100, 20, 200, 50]);
});

test("the radius is held to the command's largest", () => {
  assert.equal(areaParams([0, 0, 0], [300, 0, 400], 200)[3], 200);
  assert.equal(areaParams([0, 0, 0], [30, 0, 40], 200)[3], 50);
});

test("the circle's points lie on it, starting east", () => {
  const points = circlePoints([10, 20], 5, 4);
  assert.equal(points.length, 4);
  assert.deepEqual(points[0], [15, 20]);
  for (const [x, z] of points) assert.ok(Math.abs(Math.hypot(x - 10, z - 20) - 5) < 1e-9);
});

test("an area is drawn in BAR's colour for its command, the engine's grey for BAR's own", () => {
  assert.equal(areaColour(CommandId.Reclaim, 0.5), "rgba(128, 255, 102, 0.5)");
  assert.equal(areaColour(10100), "rgba(128, 128, 128, 1)");
});

test("the minimap shows the area as a disc in the command's colour", () => {
  const { x, z, rx, fill } = minimapArea(CommandId.Reclaim, [100, 20, 200, 50]);
  assert.deepEqual([x, z, rx], [100, 200, 50]);
  assert.deepEqual(fill, [0.5, 1.0, 0.4, 0.5]);
});
