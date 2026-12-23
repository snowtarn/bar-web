import assert from "node:assert/strict";
import { test } from "node:test";
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { TILE_LEVELS } from "./terrain.ts";
import { TerrainCopy } from "./terrain-copy.ts";
import { stepError, TerrainTiles, tileBounds } from "./terrain-tiles.ts";

// A flat map of size x size vertices with the heights `at` gives.
function map(size: number, at: (x: number, z: number) => number = () => 0): Heightmap {
  const heights = new Float32Array(size * size);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) heights[z * size + x] = at(x, z);
  return { heights, width: size, height: size, squareSize: 8 };
}

function errorsOf(tiles: TerrainTiles, t: number): number[] {
  return [...tiles.errors.subarray(t * TILE_LEVELS, (t + 1) * TILE_LEVELS)];
}

test("a plane has no error at any step", () => {
  const sloped = map(129, (x, z) => 3 * x - 2 * z);
  for (const step of [1, 2, 8, 64]) assert.equal(stepError(sloped, 64, 0, step), 0);
});

test("a spike between the vertices of a step is its error there", () => {
  const spike = map(129, (x, z) => (x === 5 && z === 6 ? 10 : 0));
  assert.equal(stepError(spike, 0, 0, 1), 0);
  assert.equal(stepError(spike, 0, 0, 2), 10); // (5, 6) is not on the grid of 2
  assert.equal(stepError(spike, 64, 0, 2), 0); // nor in the next tile
});

test("between a step's vertices the cell is two triangles split from (x + s, z) to (x, z + s)", () => {
  // a fold along that diagonal is drawn exactly by the cell's two triangles
  const fold = map(129, (x, z) => Math.max(0, 64 - x - z));
  assert.equal(stepError(fold, 0, 0, 64), 0);
  // a fold along the other diagonal is not: its middle is 32 off
  const other = map(129, (x, z) => Math.max(0, x - z));
  assert.equal(stepError(other, 0, 0, 64), 32);
});

test("a tile's bounds are its lowest and highest heights, its edges included", () => {
  const m = map(129, (x, z) => (x === 64 && z === 10 ? 7 : x === 0 && z === 0 ? -2 : 1));
  assert.deepEqual(tileBounds(m, 0, 0), [-2, 7]);
  assert.deepEqual(tileBounds(m, 64, 0), [1, 7]);
  assert.deepEqual(tileBounds(m, 64, 64), [1, 1]);
});

test("the errors grow with the level, from 0 at step 1", () => {
  const spike = map(129, (x, z) => (x === 5 && z === 6 ? 10 : 0));
  const tiles = new TerrainTiles(spike);
  assert.deepEqual([tiles.across, tiles.down], [2, 2]);
  assert.deepEqual(errorsOf(tiles, 0), [0, 10, 10, 10, 10, 10, 10]);
  assert.deepEqual(errorsOf(tiles, 1), [0, 0, 0, 0, 0, 0, 0]);
});

test("a change measures again the tiles it touches, and those only", () => {
  const m = map(129);
  const copy = new TerrainCopy(m.heights, 129, 129);
  const tiles = new TerrainTiles(m, copy.revision);
  m.heights[64 * 129 + 70] = 5; // on the edge between tiles 1 and 3
  m.heights[1 * 129 + 1] = 9; // in tile 0, but not reported
  copy.changed({ x1: 70, z1: 64, x2: 70, z2: 64 });
  tiles.update(copy);
  assert.deepEqual([...tiles.high], [0, 5, 0, 5]);
});

test("the map's bounds follow a change", () => {
  const m = map(129);
  const copy = new TerrainCopy(m.heights, 129, 129);
  const tiles = new TerrainTiles(m, copy.revision);
  assert.deepEqual([tiles.lowest, tiles.highest], [0, 0]);
  m.heights[1 * 129 + 1] = 9;
  m.heights[64 * 129 + 70] = -5;
  copy.changed({ x1: 1, z1: 1, x2: 1, z2: 1 });
  copy.changed({ x1: 70, z1: 64, x2: 70, z2: 64 });
  tiles.update(copy);
  assert.deepEqual([tiles.lowest, tiles.highest], [-5, 9]);
});

test("a copy that fell too far behind measures every tile again", () => {
  const m = map(129);
  const copy = new TerrainCopy(m.heights, 129, 129);
  const tiles = new TerrainTiles(m, copy.revision);
  m.heights[1 * 129 + 1] = 9;
  for (let k = 0; k < 5000; k++) copy.changed({ x1: 100, z1: 100, x2: 100, z2: 100 });
  tiles.update(copy);
  assert.deepEqual([...tiles.high], [9, 0, 0, 0]);
});
