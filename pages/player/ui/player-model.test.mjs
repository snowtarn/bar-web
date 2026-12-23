import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraAt, poseOnScreen } from "./player-model.mjs";

test("a followed camera holds still, then moves over the second before its next sample", () => {
  const samples = [
    [0, 0, 0, 1000, 0, 100],
    [300, 300, 0, 2000, 50, 120],
  ];
  assert.equal(cameraAt(samples, 100).x, 0);
  assert.equal(cameraAt(samples, 285).x, 150);
  assert.equal(cameraAt(samples, 285).distance, 1500);
  assert.deepEqual(cameraAt(samples, 400), { x: 300, z: 0, distance: 2000, yaw: 0.5, pitch: 1.2 });
  assert.equal(cameraAt([], 0), null);
});

test("an upright screen stands farther back than the followed player, up to twice as far", () => {
  const distanceOn = (aspect) => poseOnScreen({ distance: 900 }, aspect).distance;
  assert.equal(distanceOn(390 / 844), 1800);
  assert.equal(Math.round(distanceOn(0.95)), 1684); // all of 16:9 fits
  assert.equal(distanceOn(1.6), 900);
});
