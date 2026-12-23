import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { Bar } from "./unit-bars.ts";
import { BAR_FLOATS, DefShapes, UnitBatches } from "./unit-batches.ts";
import { type WreckBar, WreckBars } from "./wreck-bars.ts";

const WRECK = 5;
const RECLAIMED: WreckBar = { id: WRECK, bar: "reclaim", value: 0.75 };
const RESURRECTED: WreckBar = { id: WRECK, bar: "resurrect", value: 0.5 };

// Looking from the origin along -z: a wreck of radius 1 is 200 / d pixels wide at distance d.
function view() {
  const projection = perspective(mat4(), Math.PI / 2, 1, 1, 10000);
  const camera = lookAt(
    mat4(),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 0, -1),
    Float32Array.of(0, 1, 0),
  );
  return {
    viewProjection: multiply(mat4(), projection, camera),
    pixelsPerUnit: 100,
    markerPixels: 10,
  };
}

// The bars drawn over the wreck, each as [value, row, kind].
function drawn(bars: WreckBar[], { distance = 2, seen = true } = {}): number[][] {
  const shapes = new DefShapes(2);
  shapes.set(1, [0, 0, 0], 1, true);
  const place = (_: number, out: Float32Array) => {
    out.set([0, 0, -distance]);
    return seen;
  };
  const batches = new UnitBatches(2, 1);
  const wrecks = new WreckBars();
  wrecks.set(bars);
  wrecks.write({ shapes, place, def: () => 1 }, view(), batches);
  return Array.from({ length: batches.barCount }, (_, n) => {
    const bar = batches.bars.subarray(n * BAR_FLOATS);
    return [bar[3], bar[6], bar[7]] as number[];
  });
}

test("a wreck's bars stand one under the other", () => {
  assert.deepEqual(drawn([RESURRECTED, RECLAIMED]), [
    [0.5, 0, Bar.resurrect],
    [0.75, 1, Bar.reclaim],
  ]);
});

test("a wreck out of sight has none, nor has one that is small on screen", () => {
  assert.deepEqual(drawn([RECLAIMED], { seen: false }), []);
  assert.deepEqual(drawn([RECLAIMED], { distance: 4 }), []);
});
