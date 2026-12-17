// Where the piece palette (PaletteStore: per piece 16 floats, the previous and
// the current transform) lives in an RGBA32F data texture, since WebGL2 has no
// storage buffers: four texels per piece, PALETTE_WIDTH texels a row; the model
// shader fetches texel t at (t % PALETTE_WIDTH, t / PALETTE_WIDTH).
import { PALETTE_FLOATS } from "../../../scene/dist/index.js";

export const TEXELS_PER_PIECE = PALETTE_FLOATS / 4;
/** Texels a row (WebGL2 guarantees textures of 2048 a side). */
export const PALETTE_WIDTH = 1024;
export const PIECES_PER_ROW = PALETTE_WIDTH / TEXELS_PER_PIECE;

/** Rows a palette of `pieces` pieces takes. */
export function paletteRows(pieces: number): number {
  return Math.max(1, Math.ceil(pieces / PIECES_PER_ROW));
}

/** The rows holding pieces first .. first + count: [first row, row count] (into `out`). */
export function rowsOf(
  first: number,
  count: number,
  out: [number, number] = [0, 0],
): [number, number] {
  const top = Math.floor(first / PIECES_PER_ROW);
  const bottom = Math.floor((first + Math.max(1, count) - 1) / PIECES_PER_ROW);
  out[0] = top;
  out[1] = bottom - top + 1;
  return out;
}
