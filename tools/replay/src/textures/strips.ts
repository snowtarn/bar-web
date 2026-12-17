// An image cut into strips of whole block rows, so that one large image is
// encoded on several cores at once. ASTC and ETC2 encode each block on its own
// (the strips' blocks joined in order are the whole image's blocks, row by
// row), and only the last strip has a partial block row, as the whole image has.
import type { RgbaImage } from "../../../../renderer/ts/assets/src/index.ts";

/** A strip's first row and the row after its last. */
export type Rows = [start: number, end: number];

/** Rows of `height` in strips of whole `blockRows`-row blocks, each about `pixels` pixels of `width`. */
export function stripRows(
  width: number,
  height: number,
  blockRows: number,
  pixels: number,
): Rows[] {
  const blocks = Math.max(1, Math.floor(pixels / (width * blockRows)));
  const step = blocks * blockRows;
  const rows: Rows[] = [];
  for (let start = 0; start < height; start += step)
    rows.push([start, Math.min(height, start + step)]);
  return rows;
}

/** The rows `[start, end)` of `image`, copied (sending a view would send the whole image). */
export function stripOf(image: RgbaImage, [start, end]: Rows): RgbaImage {
  const rowBytes = image.width * 4;
  const data = image.data.slice(start * rowBytes, end * rowBytes);
  return { width: image.width, height: end - start, data };
}
