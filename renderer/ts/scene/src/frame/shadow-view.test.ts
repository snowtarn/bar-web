import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { mat4, project } from "../math/mat4.ts";
import { type Direction, LOWEST_SUN, ShadowView, shadowSun } from "./shadow-view.ts";

const SIZE = 2048;
const GROUND = 50;
const SUN: Direction = shadowSun(-0.6, 0.6, Math.sqrt(1 - 0.72));

function camera(x: number, z: number, distance = 1000): OrbitCamera {
  const c = new OrbitCamera();
  c.target.set([x, GROUND, z]);
  Object.assign(c, { yaw: 0.4, pitch: 1, distance });
  return c;
}

function lookingWith(c: OrbitCamera, sun = SUN): ShadowView {
  const view = new ShadowView();
  view.look(c.viewProjection(mat4(), 16 / 9), c, GROUND, sun, SIZE);
  return view;
}

const inMap = (view: ShadowView, x: number, y: number, z: number) => [
  ...project(view.matrix, x, y, z, new Float32Array(3)),
];

test("what the camera looks at is in the map", () => {
  for (const at of inMap(lookingWith(camera(3000, 2000)), 3000, GROUND, 2000).slice(0, 2))
    assert.ok(Math.abs(at) < 1, `${at}`);
});

test("a point and its shadow on the ground are one place in the map, the point nearer the sun", () => {
  const view = lookingWith(camera(3000, 2000));
  const height = 40;
  const [x, y, depth] = inMap(view, 3000, GROUND + height, 2000);
  const fall = height / SUN[1];
  const shadow = inMap(view, 3000 - SUN[0] * fall, GROUND, 2000 - SUN[2] * fall);
  assert.ok(Math.abs((x as number) - (shadow[0] as number)) < 1e-4);
  assert.ok(Math.abs((y as number) - (shadow[1] as number)) < 1e-4);
  assert.ok((depth as number) < (shadow[2] as number));
});

test("the camera moving moves the map by whole texels", () => {
  const texels = (c: OrbitCamera) =>
    ((inMap(lookingWith(c), 3000, GROUND, 2000)[0] as number) * SIZE) / 2;
  const moved = texels(camera(3000, 2000)) - texels(camera(3017.3, 2005.1));
  assert.ok(Math.abs(moved) > 1);
  assert.ok(Math.abs(moved - Math.round(moved)) < 0.01, `${moved}`);
});

test("a small zoom keeps the texels' size", () => {
  const sizes = [1000, 1002, 1004].map((d) => lookingWith(camera(0, 0, d)).texel(SIZE));
  assert.equal(new Set(sizes).size, 1);
});

test("a sun straight above has a map too", () => {
  const [x, y] = inMap(lookingWith(camera(0, 0), [0, 1, 0]), 0, GROUND, 0);
  assert.ok(Math.abs(x as number) < 1 && Math.abs(y as number) < 1);
});

test("a sun near the horizon is raised, its direction kept", () => {
  const [x, y, z] = shadowSun(0.6, 0, 0.8);
  assert.equal(y, LOWEST_SUN);
  assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
  assert.ok(Math.abs(x / z - 0.75) < 1e-6);
});
