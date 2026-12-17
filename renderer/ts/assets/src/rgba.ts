/** An RGBA8 image, rows top first, 4 bytes per pixel, no padding. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** An RGBA8 level laid out for `writeTexture`. */
export interface RgbaLevel extends RgbaImage {
  bytesPerRow: number;
  rowsPerImage: number;
}

function level(image: RgbaImage): RgbaLevel {
  return { ...image, bytesPerRow: image.width * 4, rowsPerImage: image.height };
}

/** The image upside down (last row first). */
export function flipRows(image: RgbaImage): RgbaImage {
  const { width, height, data } = image;
  const row = width * 4;
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    out.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  }
  return { width, height, data: out };
}

/** The next smaller level: each pixel the mean of (up to) 2x2 pixels. */
export function halve(image: RgbaImage): RgbaImage {
  const width = Math.max(1, image.width >> 1);
  const height = Math.max(1, image.height >> 1);
  const out = new Uint8Array(width * height * 4);
  const at = (x: number, y: number) =>
    (Math.min(y, image.height - 1) * image.width + Math.min(x, image.width - 1)) * 4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = at(2 * x, 2 * y);
      const b = at(2 * x + 1, 2 * y);
      const c = at(2 * x, 2 * y + 1);
      const d = at(2 * x + 1, 2 * y + 1);
      const data = image.data;
      for (let k = 0; k < 4; k++) {
        const sum =
          (data[a + k] as number) +
          (data[b + k] as number) +
          (data[c + k] as number) +
          (data[d + k] as number);
        out[(y * width + x) * 4 + k] = Math.round(sum / 4);
      }
    }
  }
  return { width, height, data: out };
}

/** The image and its mip levels down to 1x1. */
export function mipChain(image: RgbaImage): RgbaLevel[] {
  const levels = [level(image)];
  for (let last = image; last.width > 1 || last.height > 1; ) {
    last = halve(last);
    levels.push(level(last));
  }
  return levels;
}
