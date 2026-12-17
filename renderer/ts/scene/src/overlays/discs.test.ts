import assert from "node:assert/strict";
import { test } from "node:test";
import { DefShapes, INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { BLOB_FLOATS, writeBlobs } from "./discs.ts";

// Model instances at these places, in ranges of [definition, count].
function instances(places: number[][], ranges: [number, number][]) {
  const models = new Float32Array(places.length * INSTANCE_FLOATS);
  places.forEach((p, i) => {
    models.set(p, i * INSTANCE_FLOATS);
  });
  const flat: number[] = [];
  let first = 0;
  for (const [def, count] of ranges) {
    flat.push(def, first, count);
    first += count;
  }
  return { models, ranges: Uint32Array.from(flat), rangeCount: ranges.length };
}

const ALL = Uint8Array.of(1, 1, 1);

function shapes(): DefShapes {
  const s = new DefShapes(3);
  s.set(1, [0, 10, 0], 20, true);
  s.set(2, [0, 30, 0], 50, true);
  return s;
}

test("a disc per model instance: its place, the height of its middle, its model's radius", () => {
  const batches = instances(
    [
      [100, 5, 200],
      [300, 0, 400],
      [500, 50, 600],
    ],
    [
      [1, 2],
      [2, 1],
    ],
  );
  const out = new Float32Array(3 * BLOB_FLOATS);
  assert.equal(writeBlobs(batches, shapes(), ALL, out), 3);
  assert.deepEqual([...out], [100, 15, 200, 20, 300, 10, 400, 20, 500, 80, 600, 50]);
});

test("writes no more discs than there is room for", () => {
  const batches = instances(
    [
      [0, 0, 0],
      [1, 0, 1],
      [2, 0, 2],
    ],
    [[1, 3]],
  );
  assert.equal(writeBlobs(batches, shapes(), ALL, new Float32Array(2 * BLOB_FLOATS)), 2);
});

test("only definitions that cast one get discs (buildings do not)", () => {
  const batches = instances(
    [
      [100, 5, 200],
      [300, 0, 400],
    ],
    [
      [1, 1],
      [2, 1],
    ],
  );
  const out = new Float32Array(2 * BLOB_FLOATS);
  assert.equal(writeBlobs(batches, shapes(), Uint8Array.of(0, 0, 1), out), 1);
  assert.deepEqual([...out.subarray(0, BLOB_FLOATS)], [300, 30, 400, 50]);
});
