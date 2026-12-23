import assert from "node:assert/strict";
import { test } from "node:test";
import { mat4, project } from "../math/mat4.ts";
import { aimHeight, OrbitCamera } from "./orbit-camera.ts";

// Where a world point lands on screen (clip x, y, depth) for the camera.
function onScreen(camera: OrbitCamera, x: number, y: number, z: number, aspect = 1): number[] {
  const out = new Float32Array(3);
  project(camera.viewProjection(mat4(), aspect), x, y, z, out);
  return [...out];
}

// How far from the screen's middle the rectangle's farthest corner lands (1: the screen's edge).
function cornerReach(camera: OrbitCamera, maxX: number, maxZ: number, aspect: number): number {
  const corners = [0, maxX].flatMap((x) => [0, maxZ].map((z) => onScreen(camera, x, 0, z, aspect)));
  return Math.max(...corners.flatMap(([sx, sy]) => [Math.abs(sx ?? 0), Math.abs(sy ?? 0)]));
}

function near(actual: number, expected: number, tolerance = 1e-4): void {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);
}

test("the target is in the middle of the screen, in front of the camera", () => {
  const camera = new OrbitCamera();
  camera.target.set([1000, 50, 2000]);
  const [x, y, depth] = onScreen(camera, 1000, 50, 2000);
  near(x, 0);
  near(y, 0);
  assert.ok(depth > 0 && depth < 1);
});

test("with yaw 0, +x is to the right and -z is further up the screen", () => {
  const camera = new OrbitCamera();
  assert.ok(onScreen(camera, 100, 0, 0)[0] > 0);
  assert.ok(onScreen(camera, 0, 0, -100)[1] > 0);
});

test("panning right and forward moves the target that way on the ground", () => {
  const camera = new OrbitCamera();
  camera.pan(10, 0);
  assert.deepEqual([...camera.target], [10, 0, 0]);
  camera.pan(0, 5);
  assert.deepEqual([...camera.target], [10, 0, -5]);
});

test("pitch and distance stay within their limits", () => {
  const camera = new OrbitCamera();
  camera.rotate(0, 10);
  camera.zoom(1e9);
  assert.deepEqual([camera.pitch, camera.distance], [1.5, 40000]);
});

test("fit looks at the middle of a rectangle and keeps its corners on screen", () => {
  const camera = new OrbitCamera();
  camera.fit(0, 0, 2000, 1000, 100);
  assert.deepEqual([...camera.target], [1000, 100, 500]);
  for (const [x, z] of [
    [0, 0],
    [2000, 0],
    [0, 1000],
    [2000, 1000],
  ]) {
    const [sx, sy] = onScreen(camera, x, 100, z);
    assert.ok(Math.abs(sx) < 1 && Math.abs(sy) < 1, `corner ${x},${z} at ${sx},${sy}`);
  }
});

test("fit fills the screen: the farthest corner lands near its edge, on a wide and a narrow screen", () => {
  for (const aspect of [16 / 9, 844 / 390, 1]) {
    const camera = new OrbitCamera();
    camera.fit(0, 0, 8000, 8000, 0, aspect);
    near(cornerReach(camera, 8000, 8000, aspect), 0.92, 1e-3);
  }
});

test("fit comes closer on a wider screen", () => {
  const [square, wide] = [new OrbitCamera(), new OrbitCamera()];
  square.fit(0, 0, 8000, 8000, 0, 1);
  wide.fit(0, 0, 8000, 8000, 0, 2);
  assert.ok(wide.distance < square.distance, `${wide.distance} vs ${square.distance}`);
});

test("a camera aims at the water's surface over the sea floor, at the ground elsewhere", () => {
  assert.equal(aimHeight(-80, true), 0);
  assert.equal(aimHeight(35, true), 35);
  assert.equal(aimHeight(-80, false), -80);
});

test("settling puts the target on the surface, so the eye stays above a hill however close", () => {
  const camera = new OrbitCamera();
  camera.target.set([100, 0, 200]);
  camera.zoom(0); // as close as it comes
  const hill = (x: number, z: number) => (x === 100 && z === 200 ? 300 : 0);
  camera.settle(hill);
  assert.equal(camera.target[1], 300);
  assert.ok((camera.updateEye()[1] as number) > 300);
});

test("the target is kept over the map, and anywhere without one", () => {
  const camera = new OrbitCamera();
  camera.target.set([-5, 7, 900]);
  camera.keepOver({ width: 512, height: 512 });
  assert.deepEqual([...camera.target], [0, 7, 512]);
  camera.target.set([-5, 7, 900]);
  camera.keepOver(null);
  assert.deepEqual([...camera.target], [-5, 7, 900]);
});

test("a pixel spans the view's height at the target over the pixels", () => {
  const camera = new OrbitCamera();
  camera.distance = 1000;
  camera.fovY = Math.PI / 2; // the view is 2000 world units high at the target
  assert.ok(Math.abs(camera.perPixel(500) - 4) < 1e-9);
});

test("a camera that is not grounded keeps looking at the point in the air it was put at", () => {
  const camera = new OrbitCamera();
  camera.target.set([100, 330, 200]);
  camera.grounded = false;
  camera.settle(() => 20);
  assert.equal(camera.target[1], 330);
});
