// The shadow the ground throws on itself and on what stands on it: over each point
// of a grid, how high the shade of the hills towards the sun reaches. What is lower
// is in the shade, so the ground and the models need one filtered read of it
// (webgpu's shaders/include/ground-shade.wgsl).
//
// The shade is swept over the map once, a line of the grid after the other away from
// the sun: over a point it is as high as the higher of the ground and the shade one
// line nearer the sun, less what the sunlight falls on the way. Where the ground is
// deformed the sweep starts again there and ends where nothing changes any more.
import type { Heightmap } from "../frame/frame-uniforms.ts";
import type { Direction } from "../frame/shadow-view.ts";
import type { TerrainCopy, TerrainRect } from "./terrain-copy.ts";

/** Heightmap vertices from one of the grid's points to the next. */
export const SHADE_STEP = 2;
/** The most the sunlight falls from line to line: with the sun overhead there is no shade. */
const STEEPEST = 10_000;
/** A smaller change in height (elmos) is none. */
const SAME = 0.01;

/** One way through the grid: how many points, and from one to the next in the shade and the heightmap. */
interface Way {
  readonly count: number;
  readonly stride: number;
  readonly groundStride: number;
}

export class GroundShade {
  readonly width: number;
  readonly height: number;
  /** How high the shade reaches over each point, row by row. */
  readonly tops: Float32Array;
  /** Where the sunlight comes from (FrameUniforms.shadowSun). */
  readonly sun: Direction;
  private readonly map: Heightmap;
  private readonly alongX: boolean; // the lines follow each other along x, else along z
  private readonly lines: Way;
  private readonly across: Way; // a line's points
  private readonly reversed: boolean; // the first line, nearest the sun, is the array's last
  private readonly lean: number; // points across from a point to where its light crosses the line before
  private readonly fall: number;
  private revision: number;

  constructor(map: Heightmap, terrain: TerrainCopy, sun: Direction) {
    const [x, y, z] = sun;
    this.sun = sun;
    this.map = map;
    this.width = gridSide(map.width);
    this.height = gridSide(map.height);
    this.tops = new Float32Array(this.width * this.height);
    this.alongX = Math.abs(x) >= Math.abs(z);
    const columns = { count: this.width, stride: 1, groundStride: SHADE_STEP };
    const rows = {
      count: this.height,
      stride: this.width,
      groundStride: SHADE_STEP * map.width,
    };
    this.lines = this.alongX ? columns : rows;
    this.across = this.alongX ? rows : columns;
    const [ahead, aside] = this.alongX ? [x, z] : [z, x];
    this.reversed = ahead > 0;
    this.lean = ahead === 0 ? 0 : aside / Math.abs(ahead);
    this.fall = Math.min((SHADE_STEP * map.squareSize * y) / Math.abs(ahead), STEEPEST);
    this.revision = terrain.revision;
    this.sweep(this.all);
  }

  /** Follows the terrain; the parts of the grid that were swept again. */
  update(terrain: TerrainCopy): TerrainRect[] {
    if (terrain.revision === this.revision) return [];
    const changed = terrain.since(this.revision)?.map(gridRect) ?? [this.all];
    this.revision = terrain.revision;
    return changed.filter((r) => r.x1 <= r.x2 && r.z1 <= r.z2).map((r) => this.sweep(r));
  }

  /** The whole grid. */
  get all(): TerrainRect {
    return { x1: 0, z1: 0, x2: this.width - 1, z2: this.height - 1 };
  }

  // Sweeps from the ground changed in `r` to where the shade stays as it was; what it went over.
  private sweep(r: TerrainRect): TerrainRect {
    const last = this.lines.count - 1;
    const [low, high] = this.alongX ? [r.x1, r.x2] : [r.z1, r.z2];
    const [first, end] = this.reversed ? [last - high, last - low] : [low, high];
    const [from, to] = this.alongX ? [r.z1, r.z2] : [r.x1, r.x2];
    const swept = { from, to };
    let line = first;
    let changed: Span | null = { from, to }; // of the line before: its ground or its shade
    for (; line <= last && changed; line++) {
      const span = this.reached(changed);
      if (line <= end) widen(span, from, to);
      widen(swept, span.from, span.to);
      changed = this.sweepLine(line, span);
      if (line <= end) changed = widen(changed ?? { from, to }, from, to);
    }
    return this.rect(first, line - 1, swept);
  }

  // The points of a line that get their light past `before`, points of the line before.
  private reached({ from, to }: Span): Span {
    const edge = this.across.count - 1;
    return {
      from: Math.max(0, Math.floor(from - this.lean)),
      to: Math.min(edge, Math.ceil(to - this.lean)),
    };
  }

  // The shade over a line's points `span`; those where it changed (null: none).
  private sweepLine(line: number, span: Span): Span | null {
    const { tops, across, lean, fall } = this;
    const edge = across.count - 1;
    const start = this.place(line) * this.lines.stride;
    let from = -1;
    let to = -1;
    for (let i = span.from; i <= span.to; i++) {
      const crossed = Math.min(Math.max(i + lean, 0), edge);
      const left = Math.floor(crossed);
      const share = crossed - left;
      const a = this.blocked(line - 1, left);
      const b = share > 0 ? this.blocked(line - 1, left + 1) : a;
      const top = a + (b - a) * share - fall;
      const at = start + i * across.stride;
      if (Math.abs(top - (tops[at] as number)) > SAME) {
        if (from < 0) from = i;
        to = i;
      }
      tops[at] = top;
    }
    return from < 0 ? null : { from, to };
  }

  // Below what height no light gets past point `i` of a line: the ground there, or the shade over
  // it. Before the first line the ground goes on as it is at the map's edge.
  private blocked(line: number, i: number): number {
    const { map, tops, lines, across } = this;
    const place = this.place(Math.max(line, 0));
    const ground = map.heights[place * lines.groundStride + i * across.groundStride] as number;
    if (line < 0) return ground;
    return Math.max(ground, tops[place * lines.stride + i * across.stride] as number);
  }

  // Where a line is along the map.
  private place(line: number): number {
    return this.reversed ? this.lines.count - 1 - line : line;
  }

  private rect(first: number, end: number, { from, to }: Span): TerrainRect {
    const last = this.lines.count - 1;
    const [low, high] = this.reversed ? [last - end, last - first] : [first, end];
    return this.alongX
      ? { x1: low, x2: high, z1: from, z2: to }
      : { x1: from, x2: to, z1: low, z2: high };
  }
}

/** Points of a line, both ends included. */
interface Span {
  from: number;
  to: number;
}

function widen(span: Span, from: number, to: number): Span {
  span.from = Math.min(span.from, from);
  span.to = Math.max(span.to, to);
  return span;
}

function gridSide(vertices: number): number {
  return Math.floor((vertices - 1) / SHADE_STEP) + 1;
}

// The grid's points among the vertices of `r` (none: its ends are the wrong way round).
function gridRect(r: TerrainRect): TerrainRect {
  return {
    x1: Math.ceil(r.x1 / SHADE_STEP),
    z1: Math.ceil(r.z1 / SHADE_STEP),
    x2: Math.floor(r.x2 / SHADE_STEP),
    z2: Math.floor(r.z2 / SHADE_STEP),
  };
}
