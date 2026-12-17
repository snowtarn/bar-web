import assert from "node:assert/strict";
import { test } from "node:test";
import { TILE_LEVELS, terrainIndices, terrainPatches, tilesAlong } from "./terrain.ts";

test("the terrain grid's triangles share the vertices of neighbouring cells", () => {
  // 2 x 1 cells over 3 x 2 vertices: 0 1 2 / 3 4 5
  assert.deepEqual([...terrainIndices(2, 1)], [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4]);
});

test("each cell's two triangles turn the same way as the cell corners did before", () => {
  // corners (0,0) (1,0) (0,1), (1,0) (1,1) (0,1) of cell (0, 0) in a 1 x 1 grid
  assert.deepEqual([...terrainIndices(1, 1)], [0, 1, 2, 1, 3, 2]);
});

test("there is a patch per level, from 64 x 64 cells down to one", () => {
  const { indices, first, counts } = terrainPatches();
  assert.equal(TILE_LEVELS, 7);
  assert.deepEqual(
    counts,
    [64, 32, 16, 8, 4, 2, 1].map((n) => n * n * 6),
  );
  assert.equal(first[1], 64 * 64 * 6);
  assert.deepEqual([...indices.subarray(first[6], first[6] + 6)], [0, 1, 2, 1, 3, 2]);
});

test("a map is covered by tiles of 64 cells, the last ones partial", () => {
  assert.deepEqual(tilesAlong(897, 897), { x: 14, z: 14 });
  assert.deepEqual(tilesAlong(1537, 1153), { x: 24, z: 18 });
  assert.deepEqual(tilesAlong(100, 3), { x: 2, z: 1 });
});
