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
/** Grid cells a side of each of the eight copies drawn around the map. */
export const EDGE_CELLS = 64;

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
