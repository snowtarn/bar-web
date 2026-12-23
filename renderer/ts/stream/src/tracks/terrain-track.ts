// The terrain's changes in a track of their own: a chunk's terrain file holds
// the ground as it is at the chunk's start (the tiles of TERRAIN_TILE vertices
// a side that differ from the heightmap in the stream's header) and the
// rectangles of the heightmap rewritten in each of the chunk's frames, so that
// a seek reads one file. A chunk whose ground is the header's and that changes
// nothing has no file.
//
// Heights are stored as integers (quantise.ts): in 1/TERRAIN_STEPS elmo in a
// quantised file, as the float's exact bits in a lossless one; the start's
// tiles as their difference from the header's heights, a frame's rectangles as
// their difference from the heights before them (most of a rectangle does not
// change, or little). A rectangle's place is stored as its corner's step from
// the last rectangle's corner and its size.

import { ByteSink, ByteSource, unzigzag, WordColumn, zigzag } from "../format/columns.ts";
import {
  FLOAT_BITS,
  floatSteps,
  type Quantiser,
  residual,
  unresidual,
} from "../format/quantise.ts";
import { readTrackHeader, type TrackKind, type TrackReader } from "./track-file.ts";

const TERRAIN_FILE: TrackKind = { name: "terrain", magic: 0x54545242 /* "BRTT" */, version: 1 };
/** Heights in a quantised file: in 1/TERRAIN_STEPS elmo. */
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

/** The heightmap the changes apply to: the stream header's, as f32 bits. */
export interface TerrainBase {
  heights: Uint32Array;
  width: number;
  height: number;
}

function terrainQuantiser(quantised: boolean): Quantiser {
  return quantised ? floatSteps(TERRAIN_STEPS) : FLOAT_BITS;
}

/**
 * The ground as integers, as the writer and the reader of a file both hold it: the base's
 * heights, and over them the tiles that something was written in. The rest of the map is
 * neither copied nor looked at.
 */
export class TerrainState {
  readonly width: number;
  readonly height: number;
  readonly q: Quantiser;
  private readonly base: Uint32Array;
  private readonly written = new Map<number, Int32Array>(); // by the tile's index

  /** `base` is kept, not copied. */
  constructor(base: TerrainBase, quantised: boolean) {
    this.width = base.width;
    this.height = base.height;
    this.q = terrainQuantiser(quantised);
    this.base = base.heights;
  }

  apply(f: TerrainFrame): void {
    for (const p of f.patches) {
      let i = 0;
      this.rewrite(p, () => this.q.toInt(p.heights[i++] as number));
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
    return now === this.baseAt(vertex) ? (this.base[vertex] as number) : this.q.fromInt(now);
  }

  private baseAt(vertex: number): number {
    return this.q.toInt(this.base[vertex] as number);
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

const verticesOf = (r: Rect) => (r.x2 - r.x1 + 1) * (r.z2 - r.z1 + 1);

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

// What a file holds besides its header: places and counts as varints, heights as one column.
class TerrainColumns {
  readonly counts = new ByteSink();
  readonly values = new WordColumn();
  private corner = { x: 0, z: 0 };

  start(state: TerrainState, start: TerrainFrame): void {
    this.counts.varint(start.patches.length);
    let last = -1;
    for (const p of start.patches) {
      const index = tileIndex(p.x1, p.z1, state.width);
      this.counts.varint(index - last - 1);
      last = index;
      state.compare(p, (now, base) => {
        this.values.push(zigzag(residual(state.q, now, base)));
      });
    }
  }

  frame(state: TerrainState, f: TerrainFrame): void {
    this.counts.varint(f.patches.length);
    for (const p of f.patches) {
      this.counts.varint(zigzag(p.x1 - this.corner.x));
      this.counts.varint(zigzag(p.z1 - this.corner.z));
      this.counts.varint(p.x2 - p.x1);
      this.counts.varint(p.z2 - p.z1);
      this.corner = { x: p.x1, z: p.z1 };
      let i = 0;
      state.rewrite(p, (now) => {
        const value = state.q.toInt(p.heights[i++] as number);
        this.values.push(zigzag(residual(state.q, value, now)));
        return value;
      });
    }
  }
}

/**
 * A chunk's terrain file: the ground at its start (from `state`, the ground
 * after the chunk before) and `frames`' rectangles, for frames [firstFrame,
 * firstFrame + count). Null when there is nothing to store. `state` ends as
 * the ground after the chunk.
 */
export function encodeTerrainChunk(
  state: TerrainState,
  firstFrame: number,
  count: number,
  frames: TerrainFrame[],
  quantised: boolean,
): Uint8Array | null {
  const start = state.tiles(firstFrame - 1);
  const changing = frames.filter((f) => f.patches.length > 0);
  if (start.patches.length === 0 && changing.length === 0) return null;
  const columns = new TerrainColumns();
  columns.start(state, start);
  const byFrame = new Map(changing.map((f) => [f.frame, f]));
  for (let i = 0; i < count; i++)
    columns.frame(state, byFrame.get(firstFrame + i) ?? { frame: firstFrame + i, patches: [] });
  const sink = new ByteSink();
  const own = [quantised ? 1 : 0, state.width, state.height];
  sink.words(
    Uint32Array.of(TERRAIN_FILE.magic, TERRAIN_FILE.version, firstFrame >>> 0, count, ...own),
  );
  sink.raw(columns.counts.bytes());
  sink.words(columns.values.values());
  return sink.bytes();
}

/** A terrain file read frame by frame; `state` is the ground after the frames read (at first: the start's). */
export interface TerrainReader extends TrackReader<TerrainFrame> {
  state: TerrainState;
}

/** A chunk's terrain file, over the stream header's heightmap `base`. */
export function terrainChunkReader(bytes: Uint8Array, base: TerrainBase): TerrainReader {
  const source = new ByteSource(bytes);
  const { firstFrame, count, own } = readTrackHeader(source, TERRAIN_FILE);
  if (own[1] !== base.width || own[2] !== base.height)
    throw new Error("a terrain file of another map's size");
  const state = new TerrainState(base, own[0] === 1);
  const counts = new ByteSource(source.raw());
  const values = source.planes();
  const change = (now: number) => unresidual(state.q, now, unzigzag(values.next()));
  let last = -1;
  for (let n = counts.varint(); n > 0; n--) {
    last += counts.varint() + 1;
    state.rewrite(tileOf(last, base.width, base.height), change);
  }
  let corner = { x: 0, z: 0 };
  let at = 0;
  const next = (): TerrainFrame => {
    if (at >= count) throw new Error("terrain chunk read past its end");
    const frame: TerrainFrame = { frame: firstFrame + at++, patches: [] };
    for (let n = counts.varint(); n > 0; n--) {
      const x1 = corner.x + unzigzag(counts.varint());
      const z1 = corner.z + unzigzag(counts.varint());
      const rect = { x1, z1, x2: x1 + counts.varint(), z2: z1 + counts.varint() };
      corner = { x: x1, z: z1 };
      state.rewrite(rect, change);
      frame.patches.push(...state.patches([rect]));
    }
    return frame;
  };
  return { firstFrame, count, next, state };
}
