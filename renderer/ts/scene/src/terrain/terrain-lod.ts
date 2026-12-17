// The terrain's level of detail, chosen each frame on the CPU: per tile
// (terrain.ts) the coarsest level whose geometric error (terrain-tiles.ts),
// seen from the camera at the tile's nearest point, is at most
// `tolerance` pixels; when the tiles in view would have more cells than the
// budget, the smallest tolerance that fits is searched for (doubled until they
// fit, then narrowed down between the last two by halving the ratio, since a
// doubling can drop far more than half the cells). Tiles outside the view are
// not drawn. The tiles drawn are written grouped by level (TILE_WORDS each,
// terrain.ts), so each level is one instanced draw of its patch.

import { frustumPlanes } from "../units/unit-batches.ts";
import { patchCells, stepOf, TILE_CELLS, TILE_LEVELS, TILE_WORDS } from "./terrain.ts";
import { neighbourWord } from "./terrain-patch.ts";
import type { TerrainTiles } from "./terrain-tiles.ts";

/** Pixels of height error allowed on screen. */
export const TERRAIN_TOLERANCE = 1;
/** The default budget of cells drawn (two triangles each): 512 × 512. */
export const TERRAIN_CELLS = 512 * 512;
const MAX_DOUBLINGS = 24;
const NARROWINGS = 6; // the tolerance found is within 2^(1/64) of the smallest that fits

export class TerrainLod {
  /** The tiles drawn, TILE_WORDS each, grouped by level. */
  readonly words: Uint32Array;
  /** Per level: the first tile drawn and how many. */
  readonly first = new Uint32Array(TILE_LEVELS);
  readonly counts = new Uint32Array(TILE_LEVELS);
  /** Tiles drawn, and their cells (two triangles each). */
  count = 0;
  cells = 0;
  /** At most this many cells are drawn (unless every tile in view is at its coarsest). */
  budget = TERRAIN_CELLS;
  /** The tolerance the last choice reached (pixels). */
  tolerance = TERRAIN_TOLERANCE;
  private readonly tiles: TerrainTiles;
  private readonly squareSize: number;
  private readonly levels: Uint8Array; // per tile
  private readonly shown: Uint8Array; // per tile: in view
  private readonly scale: Float32Array; // per tile: pixels per elmo of error
  private readonly next = new Uint32Array(TILE_LEVELS); // per level: the next slot written
  private readonly planes = new Float32Array(24);
  private readonly box: Box = new Float64Array(6);

  constructor(tiles: TerrainTiles, squareSize: number) {
    this.tiles = tiles;
    this.squareSize = squareSize;
    this.words = new Uint32Array(tiles.count * TILE_WORDS);
    this.levels = new Uint8Array(tiles.count);
    this.shown = new Uint8Array(tiles.count);
    this.scale = new Float32Array(tiles.count);
  }

  /**
   * Chooses the tiles' levels for the view from `eye` through `viewProjection`
   * (pixelsPerUnit: pixels per world unit at distance 1) and writes the tiles drawn.
   */
  choose(viewProjection: Float32Array, eye: Float32Array, pixelsPerUnit: number): void {
    this.look(viewProjection, eye, pixelsPerUnit);
    this.tolerance = this.fittingTolerance();
    this.cells = this.chooseLevels(this.tolerance);
    this.write();
  }

  // The smallest tolerance (from TERRAIN_TOLERANCE up) whose tiles in view fit the budget.
  private fittingTolerance(): number {
    let fits = TERRAIN_TOLERANCE;
    for (let k = 0; k < MAX_DOUBLINGS && this.chooseLevels(fits) > this.budget; k++) fits *= 2;
    if (fits === TERRAIN_TOLERANCE) return fits;
    let ratio = 2; // fits / ratio does not fit
    for (let k = 0; k < NARROWINGS; k++) {
      ratio = Math.sqrt(ratio);
      if (this.chooseLevels(fits / ratio) <= this.budget) fits /= ratio;
    }
    return fits;
  }

  /** The level chosen for tile `t` in the last choice. */
  levelOf(t: number): number {
    return this.levels[t] as number;
  }

  // Each tile's place in the view and its error's scale on screen.
  private look(viewProjection: Float32Array, eye: Float32Array, pixelsPerUnit: number): void {
    const { tiles } = this;
    frustumPlanes(viewProjection, this.planes);
    const side = TILE_CELLS * this.squareSize;
    const { box } = this;
    for (let t = 0; t < tiles.count; t++) {
      const x = (t % tiles.across) * side;
      const z = Math.floor(t / tiles.across) * side;
      box[0] = x;
      box[1] = tiles.low[t] as number;
      box[2] = z;
      box[3] = x + side;
      box[4] = tiles.high[t] as number;
      box[5] = z + side;
      this.shown[t] = boxInView(this.planes, box) ? 1 : 0;
      this.scale[t] = pixelsPerUnit / Math.max(1, boxDistance(eye, box));
    }
  }

  // Every tile's level for `tolerance`; returns the cells of the tiles in view.
  private chooseLevels(tolerance: number): number {
    const { tiles } = this;
    let cells = 0;
    for (let t = 0; t < tiles.count; t++) {
      const level = coarsestWithin(tiles.errors, t, this.scale[t] as number, tolerance);
      this.levels[t] = level;
      if (this.shown[t] === 1) cells += patchCells(level) ** 2;
    }
    return cells;
  }

  // The tiles in view, grouped by level (a counting sort).
  private write(): void {
    const { tiles, first, counts } = this;
    counts.fill(0);
    for (let t = 0; t < tiles.count; t++) if (this.shown[t] === 1) counts[this.levelOf(t)]++;
    let at = 0;
    for (let l = 0; l < TILE_LEVELS; l++) {
      first[l] = at;
      at += counts[l] as number;
    }
    this.count = at;
    const { next } = this;
    next.set(first);
    for (let t = 0; t < tiles.count; t++) {
      if (this.shown[t] === 0) continue;
      const level = this.levelOf(t);
      const slot = next[level] as number;
      next[level] = slot + 1;
      this.writeTile(t, slot * TILE_WORDS);
    }
  }

  private writeTile(t: number, at: number): void {
    const { across } = this.tiles;
    const tx = t % across;
    const tz = Math.floor(t / across);
    const w = this.words;
    w[at] = tx * TILE_CELLS;
    w[at + 1] = tz * TILE_CELLS;
    w[at + 2] = stepOf(this.levelOf(t));
    w[at + 3] = neighbourWord(
      this.stepAt(tx - 1, tz),
      this.stepAt(tx + 1, tz),
      this.stepAt(tx, tz - 1),
      this.stepAt(tx, tz + 1),
    );
  }

  // The step chosen for the tile at (tx, tz); 0 off the map.
  private stepAt(tx: number, tz: number): number {
    const { across, down } = this.tiles;
    if (tx < 0 || tz < 0 || tx >= across || tz >= down) return 0;
    return stepOf(this.levelOf(tz * across + tx));
  }
}

/** An axis-aligned box: min x, y, z, then max x, y, z. */
export type Box = Float64Array;

/** The coarsest level of tile `t` whose error times `scale` is within `tolerance`. */
export function coarsestWithin(
  errors: Float32Array,
  t: number,
  scale: number,
  tolerance: number,
): number {
  for (let level = TILE_LEVELS - 1; level > 0; level--)
    if ((errors[t * TILE_LEVELS + level] as number) * scale <= tolerance) return level;
  return 0;
}

/** The distance from `eye` to the nearest point of `box` (0 inside). */
export function boxDistance(eye: Float32Array, box: Box): number {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const v = eye[k] as number;
    const d = Math.max((box[k] as number) - v, 0, v - (box[k + 3] as number));
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/** Whether any of `box` may be inside the planes (frustumPlanes): its farthest corner along each normal. */
export function boxInView(planes: Float32Array, box: Box): boolean {
  for (let p = 0; p < 6; p++) {
    const a = planes[p * 4] as number;
    const b = planes[p * 4 + 1] as number;
    const c = planes[p * 4 + 2] as number;
    const x = (a >= 0 ? box[3] : box[0]) as number;
    const y = (b >= 0 ? box[4] : box[1]) as number;
    const z = (c >= 0 ? box[5] : box[2]) as number;
    if (a * x + b * y + c * z + (planes[p * 4 + 3] as number) < 0) return false;
  }
  return true;
}
