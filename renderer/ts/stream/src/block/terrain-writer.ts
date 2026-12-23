// Writes the terrain track's changes into the block as the engine side does
// (engine/render-interface/RenderInterfaceTerrain.cpp): the heights into the
// heightmap region, the rectangles into the terrain log, under the log's
// sequence. A seek writes and logs only what differs between the ground before
// it and the ground at its target: per tile, the rectangle around the vertices
// that differ, so that a renderer does over just those. A move to other base heights (the map's full
// heights after the coarse ones) writes them with the ground over them, and logs the whole map.
import type { TerrainFrame, TerrainPatch } from "../tracks/terrain-track.ts";
import { type Rect, TERRAIN_TILE, tileIndex, tileOf } from "../tracks/terrain-track.ts";
import { type Layout, TERRAIN_CHANGE_BYTES, TerrainLogWord } from "./block-layout.ts";

/** Heights row by row from vertex (x1, z1) on, `across` in a row: a patch's, or a whole map's. */
interface Grid {
  heights: Uint32Array;
  x1: number;
  z1: number;
  across: number;
}

const gridOf = (p: TerrainPatch): Grid => ({ ...p, across: p.x2 - p.x1 + 1 });

export class TerrainWriter {
  private readonly u32: Uint32Array;
  private readonly heights: number; // word index of the heightmap
  private readonly width: number;
  private readonly height: number;
  private readonly log: number; // word index of the log's header
  private readonly base: Grid; // the base heights, as the block had them before any change
  private readonly changed = new Set<number>(); // tiles that may differ from the base

  // `u32`: the block, with the header's heightmap and the log's header already in it.
  constructor(u32: Uint32Array, layout: Layout) {
    this.u32 = u32;
    this.heights = layout.heightmap.offset / 4;
    this.width = layout.heightmap.width;
    this.height = layout.heightmap.height;
    this.log = layout.terrain / 4;
    const heights = u32.slice(this.heights, this.heights + this.width * this.height);
    this.base = { heights, x1: 0, z1: 0, across: this.width };
  }

  /** A frame's rewritten rectangles: their heights, then their records. */
  write(f: TerrainFrame): void {
    if (f.patches.length === 0) return;
    this.locked(f.frame, () => {
      for (const p of f.patches) {
        this.copyIn(p, gridOf(p));
        this.noteTiles(p);
      }
      return f.patches;
    });
  }

  /** The ground at a seek's target (its tiles that differ from the base): what it changes is logged. */
  reset(ground: TerrainFrame): void {
    const wanted = new Map<number, Grid>();
    for (const tile of this.changed) wanted.set(tile, this.base);
    this.changed.clear();
    for (const p of ground.patches) {
      const tile = tileIndex(p.x1, p.z1, this.width);
      wanted.set(tile, gridOf(p));
      this.changed.add(tile);
    }
    const changes = [...wanted].flatMap(([tile, grid]) => {
      const rect = this.differing(tileOf(tile, this.width, this.height), grid);
      return rect ? [{ rect, grid }] : [];
    });
    if (changes.length === 0) return;
    this.locked(ground.frame, () => {
      for (const { rect, grid } of changes) this.copyIn(rect, grid);
      return changes.map(({ rect }) => rect);
    });
  }

  /** Other base heights (float32 bits, every vertex) and the ground over them: the whole map is logged. */
  rebase(heights: Uint32Array, ground: TerrainFrame): void {
    this.base.heights.set(heights);
    this.changed.clear();
    for (const p of ground.patches) this.noteTiles(p);
    this.locked(ground.frame, () => {
      this.u32.set(this.base.heights, this.heights);
      for (const p of ground.patches) this.copyIn(p, gridOf(p));
      return [{ x1: 0, z1: 0, x2: this.width - 1, z2: this.height - 1 }];
    });
  }

  // Raises the sequence, writes, logs the rectangles `write` gives, lowers it.
  private locked(frame: number, write: () => Rect[]): void {
    const u = this.u32;
    const log = this.log;
    u[log + TerrainLogWord.sequence] = ((u[log + TerrainLogWord.sequence] as number) + 1) >>> 0;
    const rects = write();
    const capacity = u[log + TerrainLogWord.capacity] as number;
    const records = log + (u[log + TerrainLogWord.recordsOffset] as number) / 4;
    let written = u[log + TerrainLogWord.written] as number;
    for (const r of rects) {
      const at = records + (written % capacity) * (TERRAIN_CHANGE_BYTES / 4);
      u[at] = frame >>> 0;
      u[at + 1] = (r.x1 | (r.z1 << 16)) >>> 0;
      u[at + 2] = (r.x2 | (r.z2 << 16)) >>> 0;
      u[at + 3] = 0;
      written = (written + 1) >>> 0;
    }
    u[log + TerrainLogWord.written] = written;
    u[log + TerrainLogWord.frame] = frame >>> 0;
    u[log + TerrainLogWord.sequence] = ((u[log + TerrainLogWord.sequence] as number) + 1) >>> 0;
  }

  // The smallest rectangle holding every vertex of `r` whose height in the block is not `from`'s.
  private differing(r: Rect, from: Grid): Rect | null {
    const { u32 } = this;
    const { heights } = from;
    let [x1, z1, x2, z2] = [r.x2 + 1, r.z2 + 1, -1, -1];
    for (let z = r.z1; z <= r.z2; z++) {
      const row = this.heights + z * this.width;
      const fromRow = (z - from.z1) * from.across - from.x1;
      for (let x = r.x1; x <= r.x2; x++) {
        if (u32[row + x] === heights[fromRow + x]) continue;
        x1 = Math.min(x1, x);
        x2 = Math.max(x2, x);
        z1 = Math.min(z1, z);
        z2 = z;
      }
    }
    return x2 < 0 ? null : { x1, z1, x2, z2 };
  }

  // `r`'s heights in `from`, into the block.
  private copyIn(r: Rect, from: Grid): void {
    for (let z = r.z1; z <= r.z2; z++) {
      const start = (z - from.z1) * from.across + r.x1 - from.x1;
      const row = from.heights.subarray(start, start + r.x2 - r.x1 + 1);
      this.u32.set(row, this.heights + z * this.width + r.x1);
    }
  }

  private noteTiles(r: Rect): void {
    const first = (v: number) => v - (v % TERRAIN_TILE);
    for (let z = first(r.z1); z <= r.z2; z += TERRAIN_TILE)
      for (let x = first(r.x1); x <= r.x2; x += TERRAIN_TILE)
        this.changed.add(tileIndex(x, z, this.width));
  }
}
