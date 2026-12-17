// The mirror grows between frames without losing what it holds: a unit that
// continues from one frame to the next keeps interpolating from where it was.
import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf } from "../testing/frames.ts";
import { UnitMirror } from "./unit-mirror.ts";

const at = (mirror: UnitMirror, id: number, alpha: number) => {
  const out = new Float32Array(7);
  mirror.interpolate(id, alpha, out, 0);
  return out[0];
};

test("a unit keeps interpolating from where it was across a growth step", () => {
  const mirror = new UnitMirror(4);
  mirror.apply(frameOf(10, [{ id: 3, x: 100 }]));
  const crowd = Array.from({ length: 600 }, (_, i) => ({ id: 3 + i * 5, x: 200 }));
  mirror.reserve(3 + 599 * 5 + 1);
  mirror.apply(frameOf(11, crowd));
  assert.equal(mirror.count, 600);
  assert.equal(at(mirror, 3, 0.5), 150); // from 100 to 200
  assert.equal(at(mirror, 8, 0.5), 200); // new units start where they are
});

test("the mirror takes a frame of far more units than it had room for, after reserving", () => {
  const mirror = new UnitMirror(4);
  const crowd = Array.from({ length: 5000 }, (_, id) => ({ id, x: id }));
  mirror.reserve(5000);
  mirror.apply(frameOf(1, crowd));
  assert.equal(mirror.count, 5000);
  assert.equal(mirror.alive(4999), true);
  assert.equal(at(mirror, 4999, 1), 4999);
});

test("room that is enough is not replaced", () => {
  const mirror = new UnitMirror(1000);
  const { previous } = mirror;
  mirror.reserve(1000);
  assert.equal(mirror.previous, previous);
});

test("what the mirror held is alive after growing", () => {
  const mirror = new UnitMirror(4);
  mirror.apply(frameOf(10, [{ id: 2, x: 1 }]));
  mirror.reserve(10_000);
  assert.equal(mirror.alive(2), true);
  assert.equal(mirror.alive(9000), false);
});
