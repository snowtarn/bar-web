// What the terrain's level of detail knows of each tile (terrain.ts): its
// lowest and highest height (its bounds) and, per level, its geometric error:
// the largest height difference between the heightmap and the tile's patch at
// that level's step, over every heightmap vertex of the tile. Errors are made
// non-decreasing with the level, so a level that is good enough makes every
// finer one so. Kept current with the terrain copy's changes (terrain-copy.ts).

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { stepOf, TILE_CELLS, TILE_LEVELS, tilesAlong } from "./terrain.ts";
import type { TerrainCopy, TerrainRect } from "./terrain-copy.ts";

export class TerrainTiles {
  /** Tiles along x and z. */
  readonly across: number;
  readonly down: number;
  /** Per tile (row by row): its lowest and highest height. */
  readonly low: Float32Array;
  readonly high: Float32Array;
  /** The map's lowest and highest height. */
  lowest = 0;
  highest = 0;
  /** Per tile, TILE_LEVELS errors (elmos): level 0's is 0. */
  readonly errors: Float32Array;
  private readonly map: Heightmap;
  private revision: number;
  private readonly dirty: Uint8Array;

  constructor(map: Heightmap, revision = 0) {
    const tiles = tilesAlong(map.width, map.height);
    this.map = map;
    this.across = tiles.x;
    this.down = tiles.z;
    const count = tiles.x * tiles.z;
    this.low = new Float32Array(count);
    this.high = new Float32Array(count);
    this.errors = new Float32Array(count * TILE_LEVELS);
    this.dirty = new Uint8Array(count);
    this.revision = revision;
    for (let t = 0; t < count; t++) this.measure(t);
    this.measureMap();
  }

  get count(): number {
    return this.low.length;
  }

  /** Measures again the tiles the terrain's changes since the last update touched. */
  update(terrain: TerrainCopy): void {
    if (terrain.revision === this.revision) return;
    const rects = terrain.since(this.revision);
    this.revision = terrain.revision;
    if (rects === null) this.dirty.fill(1);
    else for (const r of rects) this.mark(r);
    for (let t = 0; t < this.count; t++) {
      if (this.dirty[t] === 0) continue;
      this.dirty[t] = 0;
      this.measure(t);
    }
    this.measureMap();
  }

  private measureMap(): void {
    this.lowest = Number.POSITIVE_INFINITY;
    this.highest = Number.NEGATIVE_INFINITY;
    for (let t = 0; t < this.count; t++) {
      this.lowest = Math.min(this.lowest, this.low[t] as number);
      this.highest = Math.max(this.highest, this.high[t] as number);
    }
  }

  // Marks the tiles holding any vertex of `r` (a vertex on a tile's edge is in both tiles).
  private mark(r: TerrainRect): void {
    const last = (v: number, tiles: number) => Math.min(tiles - 1, Math.floor(v / TILE_CELLS));
    const first = (v: number) => Math.max(0, Math.ceil(v / TILE_CELLS) - 1);
    for (let tz = first(r.z1); tz <= last(r.z2, this.down); tz++)
      for (let tx = first(r.x1); tx <= last(r.x2, this.across); tx++)
        this.dirty[tz * this.across + tx] = 1;
  }

  private measure(t: number): void {
    const x0 = (t % this.across) * TILE_CELLS;
    const z0 = Math.floor(t / this.across) * TILE_CELLS;
    const [low, high] = tileBounds(this.map, x0, z0);
    this.low[t] = low;
    this.high[t] = high;
    let error = 0;
    this.errors[t * TILE_LEVELS] = 0;
    for (let level = 1; level < TILE_LEVELS; level++) {
      error = Math.max(error, stepError(this.map, x0, z0, stepOf(level)));
      this.errors[t * TILE_LEVELS + level] = error;
    }
  }
}

/** The last heightmap vertex of the tile starting at x0 along a side of `vertices` vertices. */
function tileEnd(x0: number, vertices: number): number {
  return Math.min(x0 + TILE_CELLS, vertices - 1);
}

/** The lowest and highest height of the tile whose first vertex is (x0, z0). */
export function tileBounds(map: Heightmap, x0: number, z0: number): [number, number] {
  const { heights, width, height } = map;
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let z = z0; z <= tileEnd(z0, height); z++)
    for (let x = x0; x <= tileEnd(x0, width); x++) {
      const h = heights[z * width + x] as number;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  return [low, high];
}

/**
 * The largest difference between the heightmap and the tile's patch at
 * `step` (its cells' two triangles, split as terrainIndices splits them:
 * from (x + step, z) to (x, z + step)), over the tile's heightmap vertices.
 */
export function stepError(map: Heightmap, x0: number, z0: number, step: number): number {
  let error = 0;
  for (let az = z0; az < tileEnd(z0, map.height); az += step)
    for (let ax = x0; ax < tileEnd(x0, map.width); ax += step) {
      const bx = Math.min(ax + step, tileEnd(x0, map.width));
      const bz = Math.min(az + step, tileEnd(z0, map.height));
      error = Math.max(error, cellError(map, ax, az, bx, bz));
    }
  return error;
}

// The largest difference in the cell (ax, az)..(bx, bz) between the heights
// and the cell's two triangles over its corners.
function cellError(map: Heightmap, ax: number, az: number, bx: number, bz: number): number {
  const { heights, width } = map;
  const h00 = heights[az * width + ax] as number;
  const h10 = heights[az * width + bx] as number;
  const h01 = heights[bz * width + ax] as number;
  const h11 = heights[bz * width + bx] as number;
  let error = 0;
  for (let z = az; z <= bz; z++)
    for (let x = ax; x <= bx; x++) {
      const u = (x - ax) / (bx - ax);
      const v = (z - az) / (bz - az);
      const flat =
        u + v <= 1
          ? h00 + u * (h10 - h00) + v * (h01 - h00)
          : h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
      error = Math.max(error, Math.abs((heights[z * width + x] as number) - flat));
    }
  return error;
}
