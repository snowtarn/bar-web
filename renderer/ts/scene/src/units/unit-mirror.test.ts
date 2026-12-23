import assert from "node:assert/strict";
import { test } from "node:test";
import { Flags } from "../reader/layout.ts";
import { headingOf } from "../reader/orientation.ts";
import { frameOf } from "../testing/frames.ts";
import { UnitMirror } from "./unit-mirror.ts";

function placeAt(mirror: UnitMirror, id: number, alpha: number): Float32Array {
  const out = new Float32Array(7);
  mirror.interpolate(id, alpha, out, 0);
  return out;
}

const xAt = (mirror: UnitMirror, id: number, alpha: number) => placeAt(mirror, id, alpha)[0];
const headingAt = (mirror: UnitMirror, id: number, alpha: number) =>
  headingOf(placeAt(mirror, id, alpha), 3);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not near ${b}`);

test("a unit seen in the frame before moves from there", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: 2, x: 10 }]));
  mirror.apply(frameOf(2, [{ id: 2, x: 20 }]));
  assert.deepEqual([xAt(mirror, 2, 0), xAt(mirror, 2, 0.5), xAt(mirror, 2, 1)], [10, 15, 20]);
});

test("a new unit starts where it is", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, []));
  mirror.apply(frameOf(2, [{ id: 3, x: 50 }]));
  assert.equal(xAt(mirror, 3, 0), 50);
});

test("a unit missing from a frame starts afresh when it comes back", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: 1, x: 10 }]));
  mirror.apply(frameOf(2, []));
  mirror.apply(frameOf(3, [{ id: 1, x: 90 }]));
  assert.equal(xAt(mirror, 1, 0), 90);
});

test("lists the live units with their teams; destroyed ones drop out", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(
    frameOf(1, [
      { id: 4, team: 1, x: 0 },
      { id: 5, team: 2, x: 0, flags: Flags.Destroyed },
      { id: 6, team: 3, x: 0, flags: Flags.Created },
    ]),
  );
  assert.deepEqual([...mirror.ids.subarray(0, mirror.count)], [4, 6]);
  assert.deepEqual([mirror.team[4], mirror.team[6]], [1, 3]);
});

test("keeps each unit's definition", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: 2, def: 300, x: 0 }]));
  assert.equal(mirror.def[2], 300);
});

test("ignores ids beyond the mirror's size", () => {
  const mirror = new UnitMirror(4);
  mirror.apply(frameOf(1, [{ id: 9, x: 0 }]));
  assert.equal(mirror.count, 0);
});

test("orientations interpolate the short way round", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: 2, x: 0, heading: 3 }]));
  mirror.apply(frameOf(2, [{ id: 2, x: 0, heading: -3 }]));
  near(headingAt(mirror, 2, 0), 3);
  near(Math.abs(headingAt(mirror, 2, 0.5)), Math.PI);
  near(headingAt(mirror, 2, 1), -3);
});

test("a new unit starts with its own orientation; the heading is kept by id", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: 3, x: 0, heading: 1 }]));
  near(headingAt(mirror, 3, 0), 1);
  near(mirror.current[3 * 4 + 3] as number, 1);
});

test("health and build progress are fractions by id", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: 1, x: 0, health: 32768, built: 16384 }]));
  near(mirror.health[1] as number, 0.5);
  near(mirror.built[1] as number, 0.25);
});

test("a unit is alive while it is in the latest frame", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(
    frameOf(1, [
      { id: 1, x: 10 },
      { id: 2, x: 20 },
    ]),
  );
  mirror.apply(frameOf(2, [{ id: 1, x: 10 }]));
  assert.deepEqual([mirror.alive(1), mirror.alive(2), mirror.alive(99)], [true, false, false]);
});

test("after a restart no unit continues: each is drawn where the next frame has it", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(40, [{ id: 2, x: 40, heading: 1 }]));
  mirror.restart();
  mirror.apply(frameOf(10, [{ id: 2, x: 10, heading: -1 }]));
  assert.deepEqual([xAt(mirror, 2, 0), xAt(mirror, 2, 1)], [10, 10]);
  near(headingAt(mirror, 2, 0), -1);
});

test("after a restart the same frame again is applied as it is", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(40, [{ id: 2, x: 40 }]));
  mirror.restart();
  mirror.apply(frameOf(40, [{ id: 2, x: 41 }]));
  assert.equal(xAt(mirror, 2, 0), 41);
  assert.equal(mirror.alive(2), true);
});

test("knows how many frames lie between the two it holds", () => {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(5, []));
  assert.equal(mirror.step, 1);
  mirror.apply(frameOf(8, []));
  assert.equal(mirror.step, 3);
});
