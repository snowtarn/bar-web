import assert from "node:assert/strict";
import { test } from "node:test";
import { circleRound, onMinimap, shownAt, standsAt } from "./world-markers-model.mjs";

const viewer = {
  surfaceHeight: (x) => x / 10,
  unitPlace: (id) => (id === 7 ? [1, 2, 3] : null),
};
const at = (fields) => ({ place: null, unit: null, ...fields });

test("a marker is there from its first frame to its last", () => {
  const markers = [
    { id: "a", from: 10, to: 20 },
    { id: "b", from: null, to: 15 },
    { id: "c", from: null, to: null },
  ];
  const ids = (frame) => shownAt(markers, frame).map((m) => m.id);
  assert.deepEqual(
    [ids(9), ids(10), ids(20), ids(21)],
    [["b", "c"], ["a", "b", "c"], ["a", "c"], ["c"]],
  );
});

test("a marker stands on the ground, at its height, or on its unit while that is seen", () => {
  assert.deepEqual(standsAt(viewer, at({ place: { x: 100, y: null, z: 5 } })), [100, 10, 5]);
  assert.deepEqual(standsAt(viewer, at({ place: { x: 100, y: 99, z: 5 } })), [100, 99, 5]);
  assert.deepEqual(standsAt(viewer, at({ unit: 7 })), [1, 2, 3]);
  assert.equal(standsAt(viewer, at({ unit: 8 })), null);
});

test("a circle follows the ground", () => {
  const points = circleRound(viewer, [100, 0, 0], 50);
  assert.deepEqual(points[0], [150, 15, 0]);
  for (const [x, , z] of points) assert.ok(Math.abs(Math.hypot(x - 100, z) - 50) < 1e-9);
});

test("the minimap's part of the screen stays free", () => {
  const place = { x: 8, y: 8, width: 100, height: 50 };
  assert.ok(onMinimap(place, [50, 50]));
  assert.ok(!onMinimap(place, [50, 60]));
  assert.ok(!onMinimap(null, [50, 50]));
});
