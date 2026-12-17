// Small RGBA image operations the encoders need around them.
import type { RgbaImage } from "../../../../renderer/ts/assets/src/index.ts";

/** `image` grown to a multiple of `multiple` a side by repeating its last row and column. */
export function padTo(image: RgbaImage, multiple: number): RgbaImage {
  const width = Math.ceil(image.width / multiple) * multiple;
  const height = Math.ceil(image.height / multiple) * multiple;
  if (width === image.width && height === image.height) return image;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = (Math.min(y, image.height - 1) * image.width + Math.min(x, image.width - 1)) * 4;
      data.set(image.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  return { width, height, data };
}

/** The top left `width` x `height` of `image`. */
export function crop(image: RgbaImage, width: number, height: number): RgbaImage {
  if (width === image.width && height === image.height) return image;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    data.set(
      image.data.subarray(y * image.width * 4, (y * image.width + width) * 4),
      y * width * 4,
    );
  return { width, height, data };
}

/** Squared differences per channel of `b` against `a` (same size), summed. */
export function squaredErrors(a: RgbaImage, b: RgbaImage): number[] {
  if (a.width !== b.width || a.height !== b.height) throw new Error("sizes differ");
  const x = a.data;
  const y = b.data;
  let r = 0;
  let g = 0;
  let bl = 0;
  let al = 0;
  for (let i = 0; i < x.length; i += 4) {
    const dr = (x[i] as number) - (y[i] as number);
    const dg = (x[i + 1] as number) - (y[i + 1] as number);
    const db = (x[i + 2] as number) - (y[i + 2] as number);
    const da = (x[i + 3] as number) - (y[i + 3] as number);
    r += dr * dr;
    g += dg * dg;
    bl += db * db;
    al += da * da;
  }
  return [r, g, bl, al];
}

/** Peak signal to noise ratio per channel (dB, two decimals; 99 where equal) of summed squares over `pixels`. */
export function psnrOf(squares: number[], pixels: number): number[] {
  return squares.map((s) =>
    s === 0 ? 99 : Math.round(1000 * Math.log10((255 * 255 * pixels) / s)) / 100,
  );
}

/** Peak signal to noise ratio per channel of `b` against `a`. */
export function psnr(a: RgbaImage, b: RgbaImage): number[] {
  return psnrOf(squaredErrors(a, b), a.width * a.height);
}
