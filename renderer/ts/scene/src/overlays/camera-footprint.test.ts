import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { invert, mat4, project } from "../math/mat4.ts";
import { CameraFootprint } from "./camera-footprint.ts";

function near(actual: number, expected: number, tolerance = 1e-3): void {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);
}

function camera(pitch: number): Float32Array {
  const c = new OrbitCamera();
  c.target.set([2000, 30, 3000]);
  Object.assign(c, { pitch, yaw: 0.4, distance: 1500 });
  return c.viewProjection(mat4(), 1.5);
}

test("a matrix times its inverse is the identity", () => {
  const m = camera(1);
  const inverse = new Float64Array(16);
  assert.ok(invert(inverse, m));
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (m[k * 4 + r] as number) * (inverse[c * 4 + k] as number);
      near(sum, r === c ? 1 : 0, 1e-4);
    }
});

test("a matrix without an inverse is refused", () => {
  assert.equal(invert(new Float64Array(16), new Float32Array(16)), false);
});

test("the footprint's corners are where the screen's corners meet the ground", () => {
  const viewProjection = camera(1);
  const footprint = new CameraFootprint();
  assert.ok(footprint.update(viewProjection, 30));
  const clip = [-1, -1, 1, -1, 1, 1, -1, 1];
  const out = new Float32Array(3);
  for (let k = 0; k < 4; k++) {
    const [x, z] = [footprint.corners[2 * k] as number, footprint.corners[2 * k + 1] as number];
    project(viewProjection, x, 30, z, out);
    near(out[0] as number, clip[2 * k] as number);
    near(out[1] as number, clip[2 * k + 1] as number);
  }
});

test("a corner above the horizon is taken far out, not behind the camera", () => {
  const footprint = new CameraFootprint();
  footprint.update(camera(0.15), 30);
  const [farX, farZ] = [footprint.corners[6] as number, footprint.corners[7] as number];
  assert.ok(Math.hypot(farX - 2000, farZ - 3000) > 10_000);
});

test("the footprint looking straight down is a rectangle around the target", () => {
  // clip x = world x / 100, clip y = -world z / 100 (looking down), depth from y
  const m = new Float32Array([0.01, 0, 0, 0, 0, 0, -0.001, 0, 0, -0.01, 0, 0, 0, 0, 0.5, 1]);
  const footprint = new CameraFootprint();
  footprint.update(m, 0);
  assert.deepEqual(
    Array.from(footprint.corners, (v) => Math.round(v)),
    [-100, 100, 100, 100, 100, -100, -100, -100],
  );
});
