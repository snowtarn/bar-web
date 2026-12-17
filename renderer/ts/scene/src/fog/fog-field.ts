// The fog's field: the view's line-of-sight grid filtered smooth, at
// FOG_TEXELS_PER_CELL texels per cell along each side. Both backends size it
// here and both shader languages read the constant from here.

/** Texels of the fog's field per line-of-sight cell along each side. */
export const FOG_TEXELS_PER_CELL = 2;

/** The field's size in texels for a grid of width x height cells (at least one cell). */
export function fogFieldSize(width: number, height: number): [number, number] {
  return [Math.max(1, width) * FOG_TEXELS_PER_CELL, Math.max(1, height) * FOG_TEXELS_PER_CELL];
}
