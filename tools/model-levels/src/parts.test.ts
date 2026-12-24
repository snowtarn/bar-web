import assert from "node:assert/strict";
import { test } from "node:test";
import { splitByMark } from "./parts.ts";

// Three triangles: the first two share a corner by place alone, the third is apart.
const POSITIONS = Float32Array.from([0, 1, 2, 2, 3, 4, 7, 8, 9].flatMap((x) => [x, x * x, 0]));
const INDICES = Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]);

const split = (marked: number) => {
  const marks = Uint8Array.from(INDICES, (vertex) => Number(vertex === marked));
  const parts = splitByMark(INDICES, POSITIONS, marks);
  return [[...parts.marked], [...parts.rest]];
};

test("triangles that meet in a place are one part", () => {
  assert.deepEqual(split(5), [
    [0, 1, 2, 3, 4, 5],
    [6, 7, 8],
  ]);
});

test("a part apart is one of its own", () => {
  assert.deepEqual(split(6), [
    [6, 7, 8],
    [0, 1, 2, 3, 4, 5],
  ]);
});
