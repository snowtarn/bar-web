import assert from "node:assert/strict";
import { test } from "node:test";
import { TILE_CELLS } from "./terrain.ts";
import {
  neighbourWord,
  type PatchVertex,
  patchVertex,
  snapped,
  tileWords,
} from "./terrain-patch.ts";

const MAP = 4 * TILE_CELLS + 1; // vertices a side

// Vertex (i, j) of a patch at `step` of the tile at (x0, z0).
function vertex(
  x0: number,
  z0: number,
  step: number,
  neighbours: number,
  i: number,
  j: number,
  size = MAP,
): PatchVertex {
  const n = TILE_CELLS / step;
  return patchVertex(tileWords(x0, z0, step, neighbours), 0, j * (n + 1) + i, size, size);
}

// The vertices along the tile's +x edge (i = n), in order of j, without repeats.
function plusXEdge(step: number, neighbours: number): string[] {
  const n = TILE_CELLS / step;
  const out: string[] = [];
  for (let j = 0; j <= n; j++) {
    const v = vertex(0, 0, step, neighbours, n, j);
    const key = `${v.x},${v.z}`;
    if (out.at(-1) !== key) out.push(key);
  }
  return out;
}

// The vertices along the -x edge (i = 0) of the tile to the right of the first.
function minusXEdge(step: number, neighbours: number): string[] {
  const n = TILE_CELLS / step;
  const out: string[] = [];
  for (let j = 0; j <= n; j++) {
    const v = vertex(TILE_CELLS, 0, step, neighbours, 0, j);
    const key = `${v.x},${v.z}`;
    if (out.at(-1) !== key) out.push(key);
  }
  return out;
}

test("inside a tile, patch vertex (i, j) is every step-th heightmap vertex", () => {
  assert.deepEqual(vertex(64, 128, 4, 0, 3, 5), { x: 76, z: 148, span: 4 });
  assert.deepEqual(vertex(64, 128, 1, 0, 3, 5), { x: 67, z: 133, span: 1 });
});

test("an edge next to a coarser tile is moved onto that tile's grid", () => {
  const coarserRight = neighbourWord(0, 8, 0, 0);
  assert.deepEqual(vertex(0, 0, 1, coarserRight, 64, 3), { x: 64, z: 0, span: 8 });
  assert.deepEqual(vertex(0, 0, 1, coarserRight, 64, 5), { x: 64, z: 8, span: 8 });
  // inside, and on the other edges, nothing moves
  assert.deepEqual(vertex(0, 0, 1, coarserRight, 63, 5), { x: 63, z: 5, span: 1 });
  assert.deepEqual(vertex(0, 0, 1, coarserRight, 0, 5), { x: 0, z: 5, span: 1 });
});

test("an edge next to a finer tile stays on the tile's own grid", () => {
  assert.deepEqual(vertex(0, 0, 8, neighbourWord(1, 2, 4, 1), 0, 3), { x: 0, z: 24, span: 8 });
});

test("the corners never move", () => {
  const coarse = neighbourWord(64, 64, 64, 64);
  assert.deepEqual(vertex(64, 64, 1, coarse, 0, 0), { x: 64, z: 64, span: 64 });
  assert.deepEqual(vertex(64, 64, 1, coarse, 64, 64), { x: 128, z: 128, span: 64 });
});

test("two neighbouring tiles at any two steps share exactly the same edge vertices", () => {
  for (let a = 1; a <= TILE_CELLS; a *= 2)
    for (let b = 1; b <= TILE_CELLS; b *= 2) {
      const left = plusXEdge(a, neighbourWord(0, b, 0, 0));
      const right = minusXEdge(b, neighbourWord(a, 0, 0, 0));
      assert.deepEqual(left, right, `steps ${a} and ${b}`);
      assert.equal(left.length, TILE_CELLS / Math.max(a, b) + 1);
    }
});

test("vertices past the map's last row and column are clamped to it", () => {
  // a map of 100 vertices: the second tile ends at vertex 99, not 128
  assert.deepEqual(vertex(64, 64, 16, 0, 4, 4, 100), { x: 99, z: 99, span: 16 });
  assert.deepEqual(vertex(64, 64, 16, 0, 2, 1, 100), { x: 96, z: 80, span: 16 });
});

test("snapping goes to the nearest multiple, half way up", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => snapped(v, 4)),
    [0, 0, 4, 4, 4, 4, 8, 8, 8],
  );
});
