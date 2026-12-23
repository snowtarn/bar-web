// The map beyond its edges, as BAR draws it (its Map Edge Extension widget,
// luaui/Widgets/map_edge_extension2.lua, on by default): the map mirrored across
// each edge and corner, its colour the minimap's with the luminance at
// EDGE_BRIGHTNESS, lit by the mirrored ground's normals, its heights bent down by
// (d / EDGE_BEND)² for d elmos out of the map along each axis, and faded out
// between about 0.42 and 0.59 of the map's size from the edge. The backends'
// shaders (include/edge-at) do the same arithmetic per vertex and pixel; these are
// its reference, for tests.

/** The widget's brightness: the extension's luminance against the map's. */
export const EDGE_BRIGHTNESS = 0.3;
/** Elmos out from the edge at which the ground has dropped one elmo (it drops with the square). */
export const EDGE_BEND = 150;
/** How far out the extension is drawn, in map sizes: where it has faded out (0.589). */
export const EDGE_BAND = Math.sqrt(0.18 + 1 / 6);
/** The mirrored copies drawn around the map. */
export const EDGE_COPIES = 8;
/** Grid cells a side of each copy. */
export const EDGE_CELLS = 64;

// The seam: along the map's edges the copies' first cells are drawn finely, with a vertex at each
// of the heightmap's, since a copy's grid alone cuts straight across every cliff at the edge and
// leaves the sky showing between it and the ground. A square's seam is two quads: a flap from
// under the ground at the edge, which hides what the ground's level of detail leaves open, and
// the ground from the edge out to just under the next cells of the copy's grid.

/** Elmos the seam reaches under the copy's grid, where the two would else part by a pixel. */
export const SEAM_OVERLAP = 2;

const QUAD = 6; // vertices

/** The vertices of a copy, and of the seam along one heightmap square. */
export const COPY_VERTICES = EDGE_CELLS ** 2 * QUAD;
export const SEAM_VERTICES = 2 * QUAD;

/** Where copy k (0 to 7) lies: its offset in map sizes, -1 to 1 along x and z. */
export function copyOffset(k: number): [number, number] {
  const i = k >= 4 ? k + 1 : k; // the map itself (4) is not a copy
  return [(i % 3) - 1, Math.floor(i / 3) - 1];
}

/** The heights at a grid cell's corners: at (0, 0), (1, 0), (0, 1) and (1, 1). */
export type CellHeights = readonly [number, number, number, number];

/** The height of a copy's grid at (u, v) in a cell, on the one of its two triangles that is there:
 * the seam's outer row follows it. */
export function cellHeight(u: number, v: number, [h00, h10, h01, h11]: CellHeights): number {
  if (u + v < 1) return h00 + u * (h10 - h00) + v * (h01 - h00);
  return h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
}

/** The coordinate on the map that v mirrors (itself on the map), along an axis of `size`. */
export function mirrored(v: number, size: number): number {
  return size - Math.abs(size - Math.abs(v));
}

/** How far out of the map v lies along an axis of `size` (0 on it). */
export function outside(v: number, size: number): number {
  return Math.max(0, -v, v - size);
}

/** How far the ground has dropped at dx and dz elmos out of the map. */
export function edgeDrop(dx: number, dz: number): number {
  return (dx / EDGE_BEND) ** 2 + (dz / EDGE_BEND) ** 2;
}

/** How much of the extension shows at dx and dz elmos out of a map of width by height (0 to 1). */
export function edgeAlpha(dx: number, dz: number, width: number, height: number): number {
  const r2 = (dx / width) ** 2 + (dz / height) ** 2;
  return Math.min(1, Math.max(0, 1 + 6 * (0.18 - r2)));
}

/** The widget's colour: the luminance scaled by EDGE_BRIGHTNESS, the chroma kept (BT.709). */
export function edgeColour(rgb: readonly [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const drop = luma - Math.min(1, luma * EDGE_BRIGHTNESS);
  return [r - drop, g - drop, b - drop];
}
