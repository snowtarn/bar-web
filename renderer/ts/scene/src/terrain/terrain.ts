// The terrain both backends draw: the map in square tiles of TILE_CELLS
// heightmap cells, each drawn as the patch of its level (every step-th
// heightmap vertex, step = 2^level), chosen per frame (terrain-lod.ts). Plain
// data, no GPU.

/** Heightmap cells along each side of a tile. */
export const TILE_CELLS = 64;
/** Levels of detail: steps 1, 2, 4, ..., TILE_CELLS. */
export const TILE_LEVELS = Math.log2(TILE_CELLS) + 1;
/**
 * Words (u32) per drawn tile: its first heightmap vertex x and z, its step,
 * and its four neighbours' steps (a byte each: -x, +x, -z, +z; 0 at the map's edge).
 */
export const TILE_WORDS = 4;

/** The step of a level. */
export function stepOf(level: number): number {
  return 1 << level;
}

/** Cells along a side of the patch of a level. */
export function patchCells(level: number): number {
  return TILE_CELLS >> level;
}

// Two triangles per cell of a grid of cellsX by cellsZ cells, over its
// (cellsX + 1) by (cellsZ + 1) vertices numbered row by row, so that each
// vertex is shaded once instead of once per triangle it is in.
export function terrainIndices(cellsX: number, cellsZ: number): Uint32Array {
  const indices = new Uint32Array(cellsX * cellsZ * 6);
  const across = cellsX + 1;
  let at = 0;
  for (let j = 0; j < cellsZ; j++)
    for (let i = 0; i < cellsX; i++) {
      const v = j * across + i;
      indices.set([v, v + 1, v + across, v + 1, v + across + 1, v + across], at);
      at += 6;
    }
  return indices;
}

/** Every level's patch in one index buffer: level l's indices start at `first[l]`. */
export interface TerrainPatches {
  indices: Uint32Array;
  first: readonly number[];
  counts: readonly number[];
}

export function terrainPatches(): TerrainPatches {
  const patches = Array.from({ length: TILE_LEVELS }, (_, level) =>
    terrainIndices(patchCells(level), patchCells(level)),
  );
  const counts = patches.map((p) => p.length);
  const first = counts.map((_, l) => counts.slice(0, l).reduce((a, b) => a + b, 0));
  const indices = new Uint32Array(counts.reduce((a, b) => a + b, 0));
  patches.forEach((p, l) => {
    indices.set(p, first[l]);
  });
  return { indices, first, counts };
}

/** Tiles along x and z of a heightmap of width by height vertices (the last ones may be partial). */
export function tilesAlong(width: number, height: number): { x: number; z: number } {
  return {
    x: Math.max(1, Math.ceil((width - 1) / TILE_CELLS)),
    z: Math.max(1, Math.ceil((height - 1) / TILE_CELLS)),
  };
}
