import assert from "node:assert/strict";
import { test } from "node:test";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { LIGHT_FLOATS, LightFloat } from "../effects/lights.ts";
import { mat4 } from "../math/mat4.ts";
import { LightView } from "./light-view.ts";

const SIZE = 512;

function lookingAt(x: number, z: number): LightView {
  const camera = new OrbitCamera();
  camera.target.set([x, 0, z]);
  Object.assign(camera, { yaw: 0, pitch: 1, distance: 1000 });
  const view = new LightView();
  view.look(camera.viewProjection(mat4(), 16 / 9), camera, 0, SIZE);
  return view;
}

function light(x: number, z: number, endX = x): Float32Array {
  const data = new Float32Array(LIGHT_FLOATS);
  data.set([x, 0, z, 50, endX, 0, z], LightFloat.start);
  return data;
}

// Where world (x, z) is in the map: -1..1 along both.
const across = ({ area }: LightView, x: number, z: number) =>
  [
    (x - (area[0] as number)) * (area[2] as number),
    (z - (area[1] as number)) * (area[3] as number),
  ] as const;

test("the ground looked at is in the map, further z further along it", () => {
  const view = lookingAt(3000, 2000);
  const [x, z] = across(view, 3000, 2000);
  assert.ok(Math.abs(x) < 1 && Math.abs(z) < 1);
  assert.ok(across(view, 3000, 2100)[1] > z);
  assert.ok(across(view, 3100, 2000)[0] > x);
});

test("the map moves by whole texels", () => {
  const moved =
    ((across(lookingAt(3000, 2000), 0, 0)[0] - across(lookingAt(3017.3, 2000), 0, 0)[0]) * SIZE) /
    2;
  assert.ok(Math.abs(moved) > 1);
  assert.ok(Math.abs(moved - Math.round(moved)) < 0.02, `${moved}`);
});

test("it holds the lights that reach into it, and lines that cross it", () => {
  const view = lookingAt(3000, 2000);
  assert.ok(view.holds(light(3000, 2000)));
  assert.ok(!view.holds(light(20000, 2000)));
  assert.ok(!view.holds(light(3000, 20000)));
  assert.ok(view.holds(light(-20000, 2000, 20000)));
});
