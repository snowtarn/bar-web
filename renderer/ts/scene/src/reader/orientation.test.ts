import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import {
  headingOf,
  headingQuaternion,
  nlerp,
  packOrientation,
  unpackOrientation,
  upOf,
} from "./orientation.ts";

const near = (a: number, b: number, eps = 1e-4) =>
  assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);

const unpacked = (q: number[]) => {
  const [xy, zw] = packOrientation(q);
  const out = new Float32Array(4);
  unpackOrientation(xy, zw, out, 0);
  return out;
};

test("a packed quaternion unpacks to itself within the quantisation", () => {
  const q = [0, 0, 0.24740396, 0.96891242]; // a tilt of 0.5 rad about z
  for (const [i, v] of unpacked(q).entries()) near(v, q[i] as number);
});

test("the packing matches the engine side's (fixture words for heading pi/2)", () => {
  assert.deepEqual(packOrientation(headingQuaternion(Math.PI / 2)), [
    (23170 << 16) >>> 0,
    (23170 << 16) >>> 0,
  ]);
});

test("the heading of a turned quaternion is the heading it was made from", () => {
  for (const h of [0, 0.5, -1, 3]) near(headingOf(Float32Array.from(headingQuaternion(h))), h);
});

test("a tilt about z turns up towards -x", () => {
  const up = upOf(unpacked([0, 0, Math.sin(0.25), Math.cos(0.25)]), 0, new Float32Array(3));
  near(up[0] as number, -Math.sin(0.5));
  near(up[1] as number, Math.cos(0.5));
  near(up[2] as number, 0);
});

test("nlerp goes the short way round and stays a unit quaternion", () => {
  const a = Float32Array.from(headingQuaternion(0));
  const b = Float32Array.from(headingQuaternion(1).map((v) => -v)); // the same rotation, negated
  const out = new Float32Array(4);
  nlerp(a, 0, b, 0, 0.5, out, 0);
  near(headingOf(out), 0.5);
  near(Math.hypot(...out), 1);
});

test("heading and up of a quaternion allocate nothing", () => {
  const q = Float32Array.from([0.1, 0.7, 0.2, 0.68]);
  const out = new Float32Array(3);
  assert.ok(bytesPerCall(() => (out[0] = headingOf(q, 0))) < NO_ALLOCATION);
  assert.ok(bytesPerCall(() => upOf(q, 0, out)) < NO_ALLOCATION);
});
