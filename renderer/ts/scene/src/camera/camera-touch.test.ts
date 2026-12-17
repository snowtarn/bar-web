import assert from "node:assert/strict";
import { test } from "node:test";
import { CameraTouch, groundPoint } from "./camera-touch.ts";
import { OrbitCamera } from "./orbit-camera.ts";

const VIEW = { width: 800, height: 400 };

function camera(): OrbitCamera {
  const c = new OrbitCamera();
  c.target.set([2000, 100, 2000]);
  c.distance = 1500;
  c.yaw = 0.4;
  return c;
}

function near(actual: number, expected: number, tolerance = 0.01): void {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);
}

function nearPoint(actual: [number, number] | null, expected: [number, number] | null): void {
  assert.ok(actual && expected);
  near(actual[0], expected[0]);
  near(actual[1], expected[1]);
}

test("the middle of the screen looks at the camera's target", () => {
  const c = camera();
  nearPoint(groundPoint(c, [400, 200], VIEW), [2000, 2000]);
});

test("a pixel above the horizon has no ground point", () => {
  const c = camera();
  c.pitch = 0.15;
  assert.equal(groundPoint(c, [400, 0], VIEW), null);
});

test("a pan keeps the ground under the finger", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  const grabbed = groundPoint(c, [300, 250], VIEW);
  touch.pan([300, 250], [520, 120], VIEW);
  nearPoint(groundPoint(c, [520, 120], VIEW), grabbed);
});

test("zooming at a point keeps that point and changes the distance", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  const spot = groundPoint(c, [650, 300], VIEW);
  touch.zoomAt([650, 300], 0.5, VIEW);
  near(c.distance, 750);
  nearPoint(groundPoint(c, [650, 300], VIEW), spot);
});

test("a pinch zooms in as the fingers spread and the ground follows their middle", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  const spot = groundPoint(c, [300, 200], VIEW);
  touch.pinch({ from: [300, 200], to: [360, 180], scale: 2, rotation: 0.3 }, VIEW);
  near(c.distance, 750);
  near(c.yaw, 0.4); // turning is off by default
  nearPoint(groundPoint(c, [360, 180], VIEW), spot);
});

test("with rotating on, two fingers turning turn the camera about their middle", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  touch.rotates = true;
  const spot = groundPoint(c, [300, 200], VIEW);
  touch.pinch({ from: [300, 200], to: [300, 200], scale: 1, rotation: 0.3 }, VIEW);
  near(c.yaw, 0.7);
  nearPoint(groundPoint(c, [300, 200], VIEW), spot);
});

test("the point looked at stays on the map", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  touch.bounds = { width: 4096, height: 3072 };
  for (let i = 0; i < 50; i++) touch.pan([400, 200], [0, 400], VIEW);
  assert.ok(c.target[0] >= 0 && c.target[0] <= 4096);
  assert.ok(c.target[2] >= 0 && c.target[2] <= 3072);
});

test("a fling keeps panning, slows down and stops", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  touch.fling([400, 200], [1000, 0], VIEW);
  const start = c.target[0];
  assert.equal(touch.update(1 / 60), true);
  const firstStep = Math.abs(c.target[0] - start);
  assert.ok(firstStep > 0);
  const before = c.target[0];
  touch.update(1 / 60);
  assert.ok(Math.abs(c.target[0] - before) < firstStep);
  for (let i = 0; i < 300 && touch.moving; i++) touch.update(1 / 60);
  assert.equal(touch.moving, false);
});

test("a slow release does not fling, and a new touch stops a fling", () => {
  const c = camera();
  const touch = new CameraTouch(c);
  touch.fling([400, 200], [5, 5], VIEW);
  assert.equal(touch.moving, false);
  touch.fling([400, 200], [800, 0], VIEW);
  touch.pan([400, 200], [400, 200], VIEW);
  assert.equal(touch.moving, false);
});
