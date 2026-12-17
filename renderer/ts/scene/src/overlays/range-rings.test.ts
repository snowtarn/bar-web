import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { FULL_VIEW, NO_UNITS } from "../units/unit-visibility.ts";
import { RANGE_RING_FLOATS, type RangeRing, RangeRings } from "./range-rings.ts";

const RED = [1, 0, 0, 0.5] as const;

function ring(unit: number, radius: number, x = 0, z = 0): RangeRing {
  return { unit, x, z, radius, width: 2, colour: RED };
}

function mirrorWith(...ids: number[]): UnitMirror {
  const mirror = new UnitMirror(8);
  mirror.apply(
    frameOf(
      900,
      ids.map((id) => ({ id, x: 100 * id })),
    ),
  );
  return mirror;
}

function written(rings: RangeRings): number[][] {
  return Array.from({ length: rings.count }, (_, i) =>
    Array.from(rings.data.subarray(i * RANGE_RING_FLOATS, (i + 1) * RANGE_RING_FLOATS)),
  );
}

test("a ring round a place is written where it is asked", () => {
  const rings = new RangeRings();
  rings.set([ring(-1, 300, 40, 50)]);
  rings.write(mirrorWith(), FULL_VIEW, 0);
  assert.deepEqual(written(rings), [
    [40, 50, 300, 2, 1, 0, 0, 0.5, 0, Math.fround(2 * Math.PI), 0, 0],
  ]);
});

test("a ring's arc and fade are written as asked", () => {
  const rings = new RangeRings();
  rings.set([{ ...ring(-1, 300), arc: [1, 2], fade: [4000, 6000] }]);
  rings.write(mirrorWith(), FULL_VIEW, 0);
  assert.deepEqual(written(rings)[0]?.slice(8), [1, 2, 4000, 6000]);
});

test("a ring round a unit follows the unit", () => {
  const rings = new RangeRings();
  rings.set([ring(2, 500)]);
  rings.write(mirrorWith(2), FULL_VIEW, 1);
  assert.equal(written(rings)[0]?.[0], 200);
});

test("a ring of a unit that is gone is left out", () => {
  const rings = new RangeRings();
  rings.set([ring(3, 500), ring(-1, 100)]);
  rings.write(mirrorWith(2), FULL_VIEW, 1);
  assert.equal(rings.count, 1);
});

test("a ring of a unit that is not seen is left out", () => {
  const rings = new RangeRings();
  rings.set([ring(2, 500)]);
  rings.write(mirrorWith(2), NO_UNITS, 1);
  assert.equal(rings.count, 0);
});

test("the array grows to take more rings", () => {
  const rings = new RangeRings();
  rings.set(Array.from({ length: 300 }, (_, i) => ring(-1, i)));
  rings.write(mirrorWith(), FULL_VIEW, 0);
  assert.equal(rings.count, 300);
});
