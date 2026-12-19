// Writes the terrain track's changes into the block as the engine side does
// (engine/render-interface/RenderInterfaceTerrain.cpp): the heights into the
// heightmap region, the rectangles into the terrain log, under the log's
// sequence. A seek puts back the header's heights where the ground had
// changed, writes the ground at the target, and logs every tile it touched,
// so that a renderer copies just those. A move to other base heights (the map's full
// heights after the coarse ones) writes them with the ground over them, and logs the whole map.
import type { TerrainFrame, TerrainPatch } from "../tracks/terrain-track.ts";
import { forTiles, TERRAIN_TILE } from "../tracks/terrain-track.ts";
import { type Layout, TERRAIN_CHANGE_BYTES, TerrainLogWord } from "./block-layout.ts";

type Rect = Omit<TerrainPatch, "heights">;

export class TerrainWriter {
  private readonly u32: Uint32Array;
  private readonly heights: number; // word index of the heightmap
  private readonly width: number;
  private readonly height: number;
  private readonly log: number; // word index of the log's header
  private readonly base: Uint32Array; // the base heights, as the block had them before any change
  private readonly changed = new Set<number>(); // tiles that may differ from the base

  // `u32`: the block, with the header's heightmap and the log's header already in it.
  constructor(u32: Uint32Array, layout: Layout) {
    this.u32 = u32;
    this.heights = layout.heightmap.offset / 4;
    this.width = layout.heightmap.width;
    this.height = layout.heightmap.height;
    this.log = layout.terrain / 4;
    this.base = u32.slice(this.heights, this.heights + this.width * this.height);
  }

  /** A frame's rewritten rectangles: their heights, then their records. */
  write(f: TerrainFrame): void {
    if (f.patches.length === 0) return;
    this.locked(f.frame, () => {
      for (const p of f.patches) {
        this.copyIn(p, p.heights);
        this.noteTiles(p);
      }
      return f.patches;
    });
  }

  /** The ground at a seek's target (its tiles that differ from the base): every tile touched is logged. */
  reset(ground: TerrainFrame): void {
    const touched = new Set(this.changed);
    this.changed.clear();
    for (const p of ground.patches) this.noteTiles(p);
    for (const t of this.changed) touched.add(t);
    if (touched.size === 0) return;
    this.locked(ground.frame, () => {
      const rects: Rect[] = [];
      forTiles(this.width, this.height, (tile) => {
        if (!touched.has(this.tileIndex(tile.x1, tile.z1))) return;
        this.copyIn(tile, this.base, true);
        rects.push(tile);
      });
      for (const p of ground.patches) this.copyIn(p, p.heights);
      return rects;
    });
  }

  /** Other base heights (float32 bits, every vertex) and the ground over them: the whole map is logged. */
  rebase(heights: Uint32Array, ground: TerrainFrame): void {
    this.base.set(heights);
    this.changed.clear();
    for (const p of ground.patches) this.noteTiles(p);
    this.locked(ground.frame, () => {
      this.u32.set(this.base, this.heights);
      for (const p of ground.patches) this.copyIn(p, p.heights);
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

  // `r`'s heights from `from`: the rectangle's own, row by row, or (whole) a full heightmap's.
  private copyIn(r: Rect, from: Uint32Array, whole = false): void {
    const across = r.x2 - r.x1 + 1;
    for (let z = r.z1; z <= r.z2; z++) {
      const start = whole ? z * this.width + r.x1 : (z - r.z1) * across;
      this.u32.set(from.subarray(start, start + across), this.heights + z * this.width + r.x1);
    }
  }

  private noteTiles(r: Rect): void {
    const last = (v: number) => Math.floor(v / TERRAIN_TILE);
    for (let tz = last(r.z1); tz <= last(r.z2); tz++)
      for (let tx = last(r.x1); tx <= last(r.x2); tx++)
        this.changed.add(this.tileIndex(tx * TERRAIN_TILE, tz * TERRAIN_TILE));
  }

  private tileIndex(x1: number, z1: number): number {
    return (z1 / TERRAIN_TILE) * Math.ceil(this.width / TERRAIN_TILE) + x1 / TERRAIN_TILE;
  }
}
