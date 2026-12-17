import assert from "node:assert/strict";
import { test } from "node:test";
import { alongMotion, motionAt } from "./projectile-pose.ts";
import { PROJECTILE_FLOATS, ProjectileFloat } from "./shot-instances.ts";

// The image of vector v under quaternion q (x y z w).
function rotate(q: Float32Array, v: [number, number, number]): number[] {
  const [x, y, z, w] = q as unknown as [number, number, number, number];
  const [vx, vy, vz] = v;
  // t = 2 q.xyz × v; v' = v + w t + q.xyz × t
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
}

function turnedAlong(dx: number, dy: number, dz: number): Float32Array {
  const q = new Float32Array(4);
  alongMotion(Float32Array.of(dx, dy, dz), 0, q, 0);
  return q;
}

function assertClose(actual: number[], expected: number[]): void {
  for (const [k, value] of actual.entries())
    assert.ok(Math.abs(value - (expected[k] as number)) < 1e-5, `${actual} vs ${expected}`);
}

// One slot keyframed at frame 10.
function slot(position: number[], velocity: number[], acceleration: number[]): Float32Array {
  const data = new Float32Array(PROJECTILE_FLOATS);
  data.set(position, ProjectileFloat.position);
  data.set(velocity, ProjectileFloat.velocity);
  data.set(acceleration, ProjectileFloat.acceleration);
  data[ProjectileFloat.frame] = 10;
  return data;
}

test("a projectile is where the motion rule puts it, moving as its rate of change says", () => {
  const out = new Float32Array(6);
  motionAt(slot([0, 100, 0], [2, 0, 0], [0, -1, 0]), 0, 12, out);
  // k = 2: position + 2 v + 3 a; velocity + 2.5 a
  assertClose([...out], [4, 97, 0, 2, -2.5, 0]);
});

test("the model's z points along the motion and its y stays up for level flight", () => {
  const q = turnedAlong(3, 0, 4);
  assertClose(rotate(q, [0, 0, 1]), [0.6, 0, 0.8]);
  assertClose(rotate(q, [0, 1, 0]), [0, 1, 0]);
});

test("the model's x is minus the engine's side vector, direction × up", () => {
  const q = turnedAlong(0, 0, 1);
  // side = (0, 0, 1) × (0, 1, 0) = (-1, 0, 0); model x goes to (1, 0, 0)
  assertClose(rotate(q, [1, 0, 0]), [1, 0, 0]);
});

test("a steep projectile keeps a rotation with its z along the motion", () => {
  const q = turnedAlong(0.1, -1, 0);
  const length = Math.hypot(0.1, 1);
  assertClose(rotate(q, [0, 0, 1]), [0.1 / length, -1 / length, 0]);
  assertClose([Math.hypot(...q)], [1]);
});

test("no motion is no rotation", () => {
  assertClose([...turnedAlong(0, 0, 0)], [0, 0, 0, 1]);
});
