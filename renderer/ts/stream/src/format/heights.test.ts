import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coarseGrid,
  decodeHeightGrid,
  encodeHeightGrid,
  fullGrid,
  heightsOf,
  mapHeights,
  quantise,
  samplePlaces,
} from "./heights.ts";

// A map of width by height vertices whose height at (x, z) is `at(x, z)`.
function map(width: number, height: number, at: (x: number, z: number) => number) {
  const heights = new Float32Array(width * height);
  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++) heights[z * width + x] = at(x, z);
  return heights;
}

const largestError = (a: Float32Array, b: Float32Array) =>
  a.reduce((most, v, i) => Math.max(most, Math.abs(v - (b[i] as number))), 0);

const hills = (x: number, z: number) => 100 * Math.sin(x / 3) + 40 * Math.cos(z / 5) - 20;

test("quantised heights are within half a step of the heights", () => {
  const heights = map(9, 7, hills);
  const q = quantise(heights, 9, 7);
  assert.ok(largestError(heightsOf(q), heights) <= q.step / 2 + 1e-4);
});

test("the lowest and the highest height are kept", () => {
  const heights = heightsOf(quantise(Float32Array.of(-12.5, 3, 80.25), 3, 1));
  assert.equal(heights[0], -12.5);
  assert.ok(Math.abs((heights[2] as number) - 80.25) < 1e-3);
});

test("a flat map quantises to its one height", () => {
  assert.deepEqual([...heightsOf(quantise(Float32Array.of(7, 7, 7, 7), 2, 2))], [7, 7, 7, 7]);
});

test("a grid comes back from its file as it was written", () => {
  const grid = fullGrid(quantise(map(9, 7, hills), 9, 7));
  assert.deepEqual(decodeHeightGrid(encodeHeightGrid(grid)), grid);
});

test("steep steps between neighbours come back from the file", () => {
  const grid = fullGrid(
    quantise(
      map(5, 5, (x, z) => ((x + z) % 2) * 1000),
      5,
      5,
    ),
  );
  assert.deepEqual(decodeHeightGrid(encodeHeightGrid(grid)).levels, grid.levels);
});

test("a file of another kind is refused", () => {
  assert.throws(() => decodeHeightGrid(new Uint8Array(64)), /magic/);
});

test("the samples are every stride-th place and the last", () => {
  assert.deepEqual(samplePlaces(9, 4), [0, 4, 8]);
  assert.deepEqual(samplePlaces(7, 4), [0, 4, 6]);
  assert.deepEqual(samplePlaces(1, 4), [0]);
});

test("the coarse grid holds the full grid's heights at its samples", () => {
  const q = quantise(map(9, 7, hills), 9, 7);
  const coarse = coarseGrid(q);
  assert.deepEqual([coarse.width, coarse.height, coarse.mapWidth, coarse.mapHeight], [3, 3, 9, 7]);
  assert.equal(coarse.levels[1], q.levels[4]); // (4, 0)
  assert.equal(coarse.levels[5], q.levels[4 * 9 + 8]); // (8, 4)
  assert.equal(coarse.levels[8], q.levels[6 * 9 + 8]); // (8, 6), the last row and column
});

test("the map's heights from a coarse grid are the samples' between them, as planes", () => {
  const plane = (x: number, z: number) => 2 * x + 3 * z;
  const q = quantise(map(9, 7, plane), 9, 7);
  const heights = mapHeights(decodeHeightGrid(encodeHeightGrid(coarseGrid(q))));
  assert.ok(largestError(heights, map(9, 7, plane)) < 0.01);
});

test("the map's heights from a full grid are its heights", () => {
  const q = quantise(map(9, 7, hills), 9, 7);
  assert.deepEqual(mapHeights(fullGrid(q)), heightsOf(q));
});

test("a grid that does not fit the map it names is refused", () => {
  const grid = coarseGrid(quantise(map(9, 7, hills), 9, 7));
  for (const wrong of [{ stride: 0 }, { stride: 2 }, { mapWidth: 70_000 }, { mapHeight: 0 }])
    assert.throws(() => decodeHeightGrid(encodeHeightGrid({ ...grid, ...wrong })), /heights for/);
});
