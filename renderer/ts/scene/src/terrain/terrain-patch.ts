// Where the vertices of a drawn tile's patch are: the rule both backends'
// vertex shaders follow (webgpu's shaders/include/terrain-tile.wgsl, webgl2's
// shaders/include/terrain-tile.glsl), here for the tests and the CPU.
//
// Patch vertex i, j of a tile at step s is heightmap vertex (x0 + i·s, z0 + j·s).
// Seams: along an edge shared with a coarser neighbour (step e > s) the edge's
// vertices are moved along it onto the nearest vertex of the neighbour's grid
// (a multiple of e), so the edge is exactly the neighbour's: its triangles
// next to the edge collapse in part, but every edge vertex is one the
// neighbour has, with the same height read, so there are no cracks and no
// T-junctions. Vertices past the map's last row or column are clamped to it.

import { TILE_CELLS, TILE_WORDS } from "./terrain.ts";

/** Sides of a tile, as the bytes of its neighbours' word. */
export const Side = { minusX: 0, plusX: 1, minusZ: 2, plusZ: 3 } as const;

export interface PatchVertex {
  /** The heightmap vertex. */
  x: number;
  z: number;
  /** The step of the grid it lies on: the span of its normal (gridNormal). */
  span: number;
}

/** The step of the neighbour on `side` of the tile at word `at` (0: none). */
export function neighbourStep(words: Uint32Array, at: number, side: number): number {
  return ((words[at + 3] as number) >>> (8 * side)) & 0xff;
}

/** The neighbours' word: four steps, a byte each in Side's order. */
export function neighbourWord(
  minusX: number,
  plusX: number,
  minusZ: number,
  plusZ: number,
): number {
  return (minusX | (plusX << 8) | (minusZ << 16) | (plusZ << 24)) >>> 0;
}

/** `v` moved onto the nearest multiple of `e` (half way: up). */
export function snapped(v: number, e: number): number {
  return Math.floor((v + Math.floor(e / 2)) / e) * e;
}

// The grid step along a side: the coarser of the tile's and the neighbour's
// when the vertex is on that side, else the tile's.
function sideStep(words: Uint32Array, at: number, side: number, on: boolean): number {
  const step = words[at + 2] as number;
  return on ? Math.max(step, neighbourStep(words, at, side)) : step;
}

/** Vertex `index` of the patch of the tile at word `at`, on a map of width by height vertices. */
export function patchVertex(
  words: Uint32Array,
  at: number,
  index: number,
  width: number,
  height: number,
): PatchVertex {
  const step = words[at + 2] as number;
  const n = TILE_CELLS / step;
  const i = index % (n + 1);
  const j = Math.floor(index / (n + 1));
  const alongZ = Math.max(
    sideStep(words, at, Side.minusX, i === 0),
    sideStep(words, at, Side.plusX, i === n),
  );
  const alongX = Math.max(
    sideStep(words, at, Side.minusZ, j === 0),
    sideStep(words, at, Side.plusZ, j === n),
  );
  return {
    x: Math.min(snapped((words[at] as number) + i * step, alongX), width - 1),
    z: Math.min(snapped((words[at + 1] as number) + j * step, alongZ), height - 1),
    span: Math.max(alongX, alongZ),
  };
}

/** A drawn tile's words (tests and tools). */
export function tileWords(x0: number, z0: number, step: number, neighbours: number): Uint32Array {
  const words = new Uint32Array(TILE_WORDS);
  words.set([x0, z0, step, neighbours]);
  return words;
}
