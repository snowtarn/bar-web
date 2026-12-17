import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { FULL_VIEW } from "../units/unit-visibility.ts";
import { type MinimapShape, MinimapShapes, SHAPE_FLOATS, ShapeKind } from "./minimap-shapes.ts";

const GREEN = [0, 1, 0, 0.25] as const;
const WHITE = [1, 1, 1, 0.5] as const;

function shape(over: Partial<MinimapShape>): MinimapShape {
  const base = { unit: -1, kind: ShapeKind.Disc, x: 0, z: 0, rx: 100, rz: 0 };
  return { ...base, fill: GREEN, outline: WHITE, width: 2, ...over };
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

function written(shapes: MinimapShapes): number[][] {
  return Array.from({ length: shapes.count }, (_, i) =>
    Array.from(shapes.data.subarray(i * SHAPE_FLOATS, (i + 1) * SHAPE_FLOATS)),
  );
}

test("a disc at a place has its radius on both sides", () => {
  const shapes = new MinimapShapes();
  shapes.set([shape({ x: 40, z: 50, rx: 300 })]);
  shapes.write(mirrorWith(), FULL_VIEW, 0);
  const [row] = written(shapes);
  assert.deepEqual(row?.slice(0, 4), [40, 50, 300, 300]);
  assert.deepEqual(row?.slice(12, 14), [ShapeKind.Disc, 2]);
});

test("a box keeps its half sides, with its colours", () => {
  const shapes = new MinimapShapes();
  shapes.set([shape({ kind: ShapeKind.Box, rx: 30, rz: 20 })]);
  shapes.write(mirrorWith(), FULL_VIEW, 0);
  const [row] = written(shapes);
  assert.deepEqual(row?.slice(2, 12), [30, 20, 0, 1, 0, 0.25, 1, 1, 1, 0.5]);
  assert.equal(row?.[12], ShapeKind.Box);
});

test("a shape of a unit follows the unit", () => {
  const shapes = new MinimapShapes();
  shapes.set([shape({ unit: 2, x: 5 })]);
  shapes.write(mirrorWith(2), FULL_VIEW, 1);
  assert.deepEqual(written(shapes)[0]?.slice(0, 2), [205, 0]);
});

test("a shape of a unit that is gone is left out", () => {
  const shapes = new MinimapShapes();
  shapes.set([shape({ unit: 3 }), shape({})]);
  shapes.write(mirrorWith(2), FULL_VIEW, 1);
  assert.equal(shapes.count, 1);
});
