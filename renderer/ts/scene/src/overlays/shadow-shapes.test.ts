import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { DefShapes, INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { SHADOW_SHAPE_FLOATS, writeShadowShapes } from "./shadow-shapes.ts";

const DEF = 1;
const AHEAD = [0, 0, 0, 1];
const QUARTER_TURN = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; // about the vertical

// Instances of DEF, each a place and an orientation.
function instances(...places: [place: number[], turn: number[]][]) {
  const models = new Float32Array(places.length * INSTANCE_FLOATS);
  places.forEach(([place, turn], i) => {
    models.set([...place, 0, ...turn], i * INSTANCE_FLOATS);
  });
  return { models, ranges: Uint32Array.of(DEF, 0, places.length), rangeCount: 1 };
}

// DEF's box: 10 to each side, 15 high, 20 to the front and back, its middle 5 to the side.
function shapes(height = 15): DefShapes {
  const s = new DefShapes(2);
  s.setBox(DEF, [-5, 0, -20], [15, height, 20]);
  return s;
}

function written(batches: ReturnType<typeof instances>, room = 4, height = 15): number[][] {
  const out = new Float32Array(room * SHADOW_SHAPE_FLOATS);
  const count = writeShadowShapes(batches, shapes(height), out);
  return Array.from({ length: count }, (_, i) =>
    [...out.subarray(i * SHADOW_SHAPE_FLOATS, (i + 1) * SHADOW_SHAPE_FLOATS)].map(rounded),
  );
}

const rounded = (x: number) => Math.round(x * 1000) / 1000 + 0;

test("a shape is the model's box where the unit stands", () => {
  assert.deepEqual(written(instances([[100, 7, 200], AHEAD])), [[105, 7, 200, 15, 1, 0, 10, 20]]);
});

test("the box turns with the unit", () => {
  assert.deepEqual(written(instances([[100, 7, 200], QUARTER_TURN])), [
    [100, 7, 195, 15, 0, -1, 10, 20],
  ]);
});

test("a high thing's shadow falls no further than that of a box as high as it is wide", () => {
  assert.equal(written(instances([[0, 0, 0], AHEAD]), 1, 90)[0]?.[3], 20);
});

test("writing shapes allocates nothing", () => {
  const batches = instances([[0, 0, 0], AHEAD]);
  const [boxes, out] = [shapes(), new Float32Array(SHADOW_SHAPE_FLOATS)];
  const bytes = bytesPerCall(() => writeShadowShapes(batches, boxes, out));
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes`);
});

test("writes no more shapes than there is room for", () => {
  const three = instances([[0, 0, 0], AHEAD], [[1, 0, 0], AHEAD], [[2, 0, 0], AHEAD]);
  assert.equal(written(three, 2).length, 2);
});
