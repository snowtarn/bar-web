// The terrain's changes in a recording (format7/ground.ts reads them): the ground at a chunk's
// start (the tiles of TERRAIN_TILE vertices a side that differ from the map's heights) and the
// rectangles of the heightmap rewritten in each of its frames.

import type { TrackReader } from "./track-file.ts";

/** Heights are stored in 1/TERRAIN_STEPS elmo. */
export const TERRAIN_STEPS = 32;
/** Vertices a side of a tile of the ground at a chunk's start. */
export const TERRAIN_TILE = 32;

/** Heightmap vertices x1..x2 by z1..z2 (both included) and their heights (f32 bits, row by row). */
export interface TerrainPatch {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  heights: Uint32Array;
}

/** A frame's rewritten rectangles, in the order the engine side logged them. */
export interface TerrainFrame {
  frame: number;
  patches: TerrainPatch[];
}

/** The heightmap the changes apply to: the map's, as f32 bits. */
export interface TerrainBase {
  heights: Uint32Array;
  width: number;
  height: number;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** A height's bits as a whole number of steps, and back. */
function toSteps(word: number): number {
  u32[0] = word;
  return Math.round((f32[0] as number) * TERRAIN_STEPS);
}

function fromSteps(steps: number): number {
  f32[0] = steps / TERRAIN_STEPS;
  return u32[0] as number;
}

/**
 * The ground as integers, as the writer and the reader of a recording both hold it: the base's
 * heights, and over them the tiles that something was written in. The rest of the map is
 * neither copied nor looked at.
 */
export class TerrainState {
  readonly width: number;
  readonly height: number;
  private readonly base: Uint32Array;
  private readonly written = new Map<number, Int32Array>(); // by the tile's index

  /** `base` is kept, not copied. */
  constructor(base: TerrainBase) {
    this.width = base.width;
    this.height = base.height;
    this.base = base.heights;
  }

  apply(f: TerrainFrame): void {
    for (const p of f.patches) {
      let i = 0;
      this.rewrite(p, () => toSteps(p.heights[i++] as number));
    }
  }

  /** Gives every vertex of `r`, row by row, the height `next` makes of the one held now. */
  rewrite(r: Rect, next: (now: number) => number): void {
    this.forRuns(r, (tile, at, count) => {
      for (let i = at; i < at + count; i++) tile[i] = next(tile[i] as number);
    });
  }

  /** Calls `visit` with each vertex of `r`, row by row: its height now and the base's. */
  compare(r: Rect, visit: (now: number, base: number) => void): void {
    this.forRuns(r, (tile, at, count, vertex) => {
      for (let i = 0; i < count; i++) visit(tile[at + i] as number, this.baseAt(vertex + i));
    });
  }

  /** The tiles that differ from the base, with their heights: the ground as changes from the base. */
  tiles(frame: number): TerrainFrame {
    const rects = [...this.written.keys()]
      .filter((index) => this.differs(index))
      .sort((a, b) => a - b)
      .map((index) => tileOf(index, this.width, this.height));
    return { frame, patches: this.patches(rects) };
  }

  private differs(index: number): boolean {
    const tile = this.tile(index);
    const { x1, z1, x2, z2 } = tileOf(index, this.width, this.height);
    for (let z = z1; z <= z2; z++)
      for (let x = x1; x <= x2; x++)
        if (tile[placeIn(x, z)] !== this.baseAt(z * this.width + x)) return true;
    return false;
  }

  /** `rects` as patches of the heights held now, in one array (a message carries it as one). */
  patches(rects: Rect[]): TerrainPatch[] {
    const all = new Uint32Array(rects.reduce((n, r) => n + verticesOf(r), 0));
    let to = 0;
    return rects.map((r) => {
      const from = to;
      this.forRuns(r, (tile, at, count, vertex) => {
        for (let i = 0; i < count; i++) all[to++] = this.word(tile[at + i] as number, vertex + i);
      });
      return { ...r, heights: all.subarray(from, to) };
    });
  }

  // The float of a height held at `vertex`: where it is the base's, the base's own float, so
  // that a vertex has the same height whether its tile or a rectangle around it was given.
  private word(now: number, vertex: number): number {
    return now === this.baseAt(vertex) ? (this.base[vertex] as number) : fromSteps(now);
  }

  private baseAt(vertex: number): number {
    return toSteps(this.base[vertex] as number);
  }

  // Calls `visit` with the runs of `r`'s vertices that lie in one row of one tile, row by row:
  // the tile, the run's place in it and its length, and its first vertex in the map.
  private forRuns(
    r: Rect,
    visit: (tile: Int32Array, at: number, count: number, vertex: number) => void,
  ): void {
    for (let z = r.z1; z <= r.z2; z++)
      for (let x = r.x1; x <= r.x2; ) {
        const count = Math.min(TERRAIN_TILE - (x % TERRAIN_TILE), r.x2 - x + 1);
        const tile = this.tile(tileIndex(x, z, this.width));
        visit(tile, placeIn(x, z), count, z * this.width + x);
        x += count;
      }
  }

  // A tile's heights, the base's until something is written in it.
  private tile(index: number): Int32Array {
    return this.written.get(index) ?? this.copyTile(index);
  }

  private copyTile(index: number): Int32Array {
    const copy = new Int32Array(TERRAIN_TILE * TERRAIN_TILE);
    const { x1, z1, x2, z2 } = tileOf(index, this.width, this.height);
    for (let z = z1; z <= z2; z++)
      for (let x = x1; x <= x2; x++) copy[placeIn(x, z)] = this.baseAt(z * this.width + x);
    this.written.set(index, copy);
    return copy;
  }
}

/** Heightmap vertices x1..x2 by z1..z2, both included. */
export type Rect = Omit<TerrainPatch, "heights">;

export const verticesOf = (r: Rect) => (r.x2 - r.x1 + 1) * (r.z2 - r.z1 + 1);

// A vertex's place in its tile.
const placeIn = (x: number, z: number) => (z % TERRAIN_TILE) * TERRAIN_TILE + (x % TERRAIN_TILE);

/** The index of the tile holding vertex (x, z), the tiles counted row by row. */
export function tileIndex(x: number, z: number, width: number): number {
  const across = Math.ceil(width / TERRAIN_TILE);
  return Math.floor(z / TERRAIN_TILE) * across + Math.floor(x / TERRAIN_TILE);
}

/** The tile of an index, on a map of width by height vertices (the last ones cut at its edges). */
export function tileOf(index: number, width: number, height: number): Rect {
  const across = Math.ceil(width / TERRAIN_TILE);
  const x1 = (index % across) * TERRAIN_TILE;
  const z1 = Math.floor(index / across) * TERRAIN_TILE;
  return {
    x1,
    z1,
    x2: Math.min(width, x1 + TERRAIN_TILE) - 1,
    z2: Math.min(height, z1 + TERRAIN_TILE) - 1,
  };
}

/** A chunk's ground read frame by frame; `state` is the ground after the frames read (at first: the start's). */
export interface TerrainReader extends TrackReader<TerrainFrame> {
  state: TerrainState;
}
