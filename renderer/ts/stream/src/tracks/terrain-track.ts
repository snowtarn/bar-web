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

/** The ground as integers, as the writer and the reader of a file both hold it. */
export class TerrainState {
  readonly width: number;
  readonly height: number;
  readonly q: Quantiser;
  private readonly base: Int32Array;
  readonly now: Int32Array;

  constructor(base: TerrainBase, quantised: boolean) {
    this.width = base.width;
    this.height = base.height;
    this.q = terrainQuantiser(quantised);
    this.base = Int32Array.from(base.heights, (word) => this.q.toInt(word));
    this.now = this.base.slice();
  }

  apply(f: TerrainFrame): void {
    for (const p of f.patches) {
      let i = 0;
      forRect(p, this.width, (at) => {
        this.now[at] = this.q.toInt(p.heights[i++] as number);
      });
    }
  }

  baseAt(at: number): number {
    return this.base[at] as number;
  }

  /** The tiles that differ from the base, with their heights: the ground as changes from the base. */
  tiles(frame: number): TerrainFrame {
    const patches: TerrainPatch[] = [];
    forTiles(this.width, this.height, (tile) => {
      if (this.differs(tile)) patches.push(this.patch(tile));
    });
    return { frame, patches };
  }

  private differs(r: Rect): boolean {
    let found = false;
    forRect(r, this.width, (at) => {
      if (this.now[at] !== this.base[at]) found = true;
    });
    return found;
  }

  /** `r` as a patch of the heights held now. */
  patch(r: Rect): TerrainPatch {
    const heights = new Uint32Array((r.x2 - r.x1 + 1) * (r.z2 - r.z1 + 1));
    let i = 0;
    forRect(r, this.width, (at) => {
      heights[i++] = this.q.fromInt(this.now[at] as number);
    });
    return { ...r, heights };
  }
}

type Rect = Omit<TerrainPatch, "heights">;

/** Calls `visit` with the index of every vertex of `r`, row by row. */
function forRect(r: Rect, width: number, visit: (at: number) => void): void {
  for (let z = r.z1; z <= r.z2; z++)
    for (let at = z * width + r.x1; at <= z * width + r.x2; at++) visit(at);
}

/** The tiles of a map of width by height vertices, row by row (the last ones cut at its edges). */
export function forTiles(width: number, height: number, visit: (tile: Rect) => void): void {
  for (let z1 = 0; z1 < height; z1 += TERRAIN_TILE)
    for (let x1 = 0; x1 < width; x1 += TERRAIN_TILE)
      visit({
        x1,
        z1,
        x2: Math.min(width, x1 + TERRAIN_TILE) - 1,
        z2: Math.min(height, z1 + TERRAIN_TILE) - 1,
      });
}

const tilesAcross = (width: number) => Math.ceil(width / TERRAIN_TILE);

function tileOf(index: number, width: number, height: number): Rect {
  const x1 = (index % tilesAcross(width)) * TERRAIN_TILE;
  const z1 = Math.floor(index / tilesAcross(width)) * TERRAIN_TILE;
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
      const index = (p.z1 / TERRAIN_TILE) * tilesAcross(state.width) + p.x1 / TERRAIN_TILE;
      this.counts.varint(index - last - 1);
      last = index;
      forRect(p, state.width, (at) => {
        this.values.push(zigzag(residual(state.q, state.now[at] as number, state.baseAt(at))));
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
      forRect(p, state.width, (at) => {
        const value = state.q.toInt(p.heights[i++] as number);
        this.values.push(zigzag(residual(state.q, value, state.now[at] as number)));
        state.now[at] = value;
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

/** A terrain file read frame by frame; `state` is the ground after the frames read. */
interface TerrainReader extends TrackReader<TerrainFrame> {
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
  const start: TerrainFrame = { frame: firstFrame - 1, patches: [] };
  let last = -1;
  for (let n = counts.varint(); n > 0; n--) {
    last += counts.varint() + 1;
    const tile = tileOf(last, base.width, base.height);
    forRect(tile, base.width, (at) => {
      state.now[at] = unresidual(state.q, state.baseAt(at), unzigzag(values.next()));
    });
    start.patches.push(state.patch(tile));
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
      forRect(rect, base.width, (v) => {
        state.now[v] = unresidual(state.q, state.now[v] as number, unzigzag(values.next()));
      });
      frame.patches.push(state.patch(rect));
    }
    return frame;
  };
  return { firstFrame, count, start, next, state };
}
