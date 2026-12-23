// The parts of the map beyond its edges (map-edge.ts) that are in view: each mirrored
// copy and each side of the seam is drawn when its bounds may be in the view. The backends
// draw them as ranges of the vertices edge.wgsl and edge.vert number: the copies in
// order, then the seam's sides; parts that follow each other are one range.
//
// A part's bounds are four columns, at its corners, up to the map's highest ground and down
// to its lowest less what the ground has dropped by there. The drop is convex, so the
// ground between lies above the straight lines between the columns' feet. A box down to the
// deepest corner would reach far under the map's edge, into the view of its middle.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { frustumPlanes } from "../units/unit-batches.ts";
import {
  COPY_VERTICES,
  copyOffset,
  EDGE_BAND,
  EDGE_CELLS,
  EDGE_COPIES,
  edgeDrop,
  outside,
  SEAM_OVERLAP,
  SEAM_VERTICES,
} from "./map-edge.ts";
import type { TerrainTiles } from "./terrain-tiles.ts";

const PARTS = EDGE_COPIES + 4;

export class EdgeView {
  /** The vertices to draw: `count` ranges, each of `vertices` from `first` on. */
  readonly first = new Uint32Array(PARTS);
  readonly vertices = new Uint32Array(PARTS);
  count = 0;
  private readonly tiles: TerrainTiles;
  private readonly parts: readonly Part[];
  private readonly planes = new Float32Array(24);

  constructor(tiles: TerrainTiles, map: Heightmap) {
    this.tiles = tiles;
    this.parts = [...copies(map), ...seamSides(map)];
  }

  /** Finds the parts in the view through `viewProjection`. */
  choose(viewProjection: Float32Array): void {
    const { lowest, highest } = this.tiles;
    frustumPlanes(viewProjection, this.planes);
    this.count = 0;
    let at = 0;
    for (const { columns, vertices } of this.parts) {
      if (columnsInView(this.planes, columns, lowest, highest)) this.add(at, vertices);
      at += vertices;
    }
  }

  private add(first: number, vertices: number): void {
    const last = this.count - 1;
    if (last >= 0 && (this.first[last] as number) + (this.vertices[last] as number) === first) {
      this.vertices[last] = (this.vertices[last] as number) + vertices;
      return;
    }
    this.first[this.count] = first;
    this.vertices[this.count++] = vertices;
  }
}

/** A part: x, z and the drop at each of its four columns, and its vertices. */
interface Part {
  columns: Float64Array;
  vertices: number;
}

/** Whether anything between the columns, from the lowest ground less their drop to the highest, may be inside the planes. */
function columnsInView(
  planes: Float32Array,
  columns: Float64Array,
  lowest: number,
  highest: number,
): boolean {
  for (let p = 0; p < 24; p += 4)
    if (!anyColumnInside(planes, p, columns, lowest, highest)) return false;
  return true;
}

// Whether any column reaches inside the plane at `p`.
function anyColumnInside(
  planes: Float32Array,
  p: number,
  columns: Float64Array,
  lowest: number,
  highest: number,
): boolean {
  const b = planes[p + 1] as number;
  for (let c = 0; c < columns.length; c += 3) {
    const y = b >= 0 ? highest : lowest - (columns[c + 2] as number);
    const xz =
      (planes[p] as number) * (columns[c] as number) +
      (planes[p + 2] as number) * (columns[c + 1] as number);
    if (xz + b * y + (planes[p + 3] as number) >= 0) return true;
  }
  return false;
}

type Span = readonly [number, number];

/** The map's sides in elmos. */
function sides({ width, height, squareSize }: Heightmap): Span {
  return [(width - 1) * squareSize, (height - 1) * squareSize];
}

function part(map: Heightmap, xs: Span, zs: Span, vertices: number, under = 0): Part {
  const [width, height] = sides(map);
  const corners = xs.flatMap((x) => zs.map((z) => [x, z] as const));
  const columns = corners.flatMap(([x, z]) => [
    x,
    z,
    edgeDrop(outside(x, width), outside(z, height)) + under,
  ]);
  return { columns: Float64Array.from(columns), vertices };
}

// Along an axis of `size`: from `from` to `to` elmos beyond its near (-1) or far (1) end, or all of it (0).
function span(offset: number, size: number, from: number, to: number): Span {
  if (offset < 0) return [-to, -from];
  if (offset > 0) return [size + from, size + to];
  return [0, size];
}

function copies(map: Heightmap): Part[] {
  const [x, z] = sides(map);
  return Array.from({ length: EDGE_COPIES }, (_, k) => {
    const [dx, dz] = copyOffset(k);
    const xs = span(dx, x, 0, x * EDGE_BAND);
    const zs = span(dz, z, 0, z * EDGE_BAND);
    return part(map, xs, zs, COPY_VERTICES);
  });
}

// The seam's sides in the shaders' order: z = 0, its far side, x = 0, its far side. Each reaches
// a square under the map, and follows the corners of the grid's second cells out from it.
function seamSides(map: Heightmap): Part[] {
  const [x, z] = sides(map);
  const s = map.squareSize;
  const across = (offset: number, size: number) =>
    span(offset, size, -s, (2 * size * EDGE_BAND) / EDGE_CELLS + SEAM_OVERLAP);
  const alongX = (offset: number) =>
    part(map, [0, x], across(offset, z), (map.width - 1) * SEAM_VERTICES, s);
  const alongZ = (offset: number) =>
    part(map, across(offset, x), [0, z], (map.height - 1) * SEAM_VERTICES, s);
  return [alongX(-1), alongX(1), alongZ(-1), alongZ(1)];
}
