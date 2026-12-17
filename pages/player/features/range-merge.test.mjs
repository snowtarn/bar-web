import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeRings } from "./range-merge.mjs";

const LOOK = { colour: [1, 0, 0, 0.8], width: 2 };
const ring = (unit, radius) => ({ unit, radius, colour: LOOK.colour, width: 2, look: LOOK });
const at = (places) => (r) => places[r.unit];
const outline = (rings) => rings.filter((r) => r.arc);
const arcLength = ([from, to]) => to - from;

test("a lone ring is its whole outline", () => {
  const merged = mergeRings([ring(1, 100)], at({ 1: { x: 0, z: 0 } }));
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].arc, [0, 2 * Math.PI]);
  assert.equal(merged[0].colour[3], 0.8);
});

test("two rings far apart each keep their outline, and get a faint ring", () => {
  const merged = mergeRings(
    [ring(1, 100), ring(2, 100)],
    at({ 1: { x: 0, z: 0 }, 2: { x: 500, z: 0 } }),
  );
  assert.equal(outline(merged).length, 2);
  const faint = merged.filter((r) => !r.arc);
  assert.equal(faint.length, 2);
  assert.ok(faint.every((r) => r.colour[3] < 0.2 && r.width < 2));
});

test("a ring wholly inside another has no outline", () => {
  const merged = mergeRings(
    [ring(1, 100), ring(2, 300)],
    at({ 1: { x: 10, z: 0 }, 2: { x: 0, z: 0 } }),
  );
  assert.deepEqual(
    outline(merged).map((r) => r.unit),
    [2],
  );
});

test("two overlapping rings of one size lose the part inside the other", () => {
  const merged = mergeRings(
    [ring(1, 100), ring(2, 100)],
    at({ 1: { x: 0, z: 0 }, 2: { x: 100, z: 0 } }),
  );
  // Each is covered over 2 * acos(1/2) = 120 degrees (an arc may be split at the angle 0).
  for (const unit of [1, 2]) {
    const total = outline(merged)
      .filter((r) => r.unit === unit)
      .reduce((sum, r) => sum + arcLength(r.arc), 0);
    assert.ok(Math.abs(total - (4 * Math.PI) / 3) < 1e-9);
  }
});

test("stacked rings leave one", () => {
  const merged = mergeRings(
    [ring(1, 100), ring(2, 100)],
    at({ 1: { x: 0, z: 0 }, 2: { x: 0, z: 0 } }),
  );
  assert.equal(outline(merged).length, 1);
});

test("rings of other looks are merged on their own", () => {
  const other = { colour: [0, 1, 0, 0.8], width: 2 };
  const green = { ...ring(2, 300), colour: other.colour, look: other };
  const merged = mergeRings([ring(1, 100), green], at({ 1: { x: 0, z: 0 }, 2: { x: 0, z: 0 } }));
  assert.equal(outline(merged).length, 2);
});

test("a crowd of hundreds is still drawn (BAR's defence widget has no limit)", () => {
  const rings = Array.from({ length: 400 }, (_, i) => ring(i, 100));
  const merged = mergeRings(rings, (r) => ({ x: r.unit * 1000, z: 0 }));
  assert.equal(outline(merged).length, 400);
});

test("the faint rings of a crowd are fainter than those of a pair", () => {
  const faint = (n) =>
    mergeRings(
      Array.from({ length: n }, (_, i) => ring(i, 100)),
      () => ({ x: 0, z: 0 }),
    ).find((r) => !r.arc).colour[3];
  assert.ok(faint(36) < faint(2) / 4);
});

test("a look with an outline offset keeps its outline longer than its faint rings", () => {
  const far = { ...LOOK, outlineFadeOffset: 2500 };
  const rings = [1, 2].map((unit) => ({ ...ring(unit, 100), look: far, fade: [4000, 6000] }));
  const merged = mergeRings(rings, at({ 1: { x: 0, z: 0 }, 2: { x: 500, z: 0 } }));
  assert.deepEqual(outline(merged)[0].fade, [6500, 8500]);
  assert.deepEqual(merged.find((r) => !r.arc).fade, [4000, 6000]);
});
