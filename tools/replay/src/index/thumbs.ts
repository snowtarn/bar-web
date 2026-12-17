// From a map's SMF file: its thumbnail (the largest minimap level, at the map's
// proportions, as a JPEG) and its minimap alone (the nine BC1 levels as the SMF holds
// them, 699,048 bytes, Brotli 11), which is all the watch page's first picture needs
// of the map (the whole file is 0.9 to 7 MB).
import { brotliCompressSync, constants } from "node:zlib";
import jpeg from "jpeg-js";
import { decodeBc1 } from "../../../../renderer/ts/assets/src/bc.ts";
import { readSmf } from "../../../../renderer/ts/assets/src/smf.ts";
import { fitIn, resample, type Size } from "../common/resample.ts";

// The landing page's picture box (16:9) at 2x to 3x: 341 by 192 CSS pixels on a
// laptop, 261 by 147 on a phone. The map is fitted in it whole: a square map is
// 432 pixels square, a map twice as wide as high 768 by 384.
export const THUMB_BOX = { width: 768, height: 432 };
const THUMB_QUALITY = 80;

// The thumbnail's file, from replays/.
export function mapThumbPath(slug: string): string {
  return `thumbs/${slug}.jpg`;
}

// "Supreme Isthmus v2.1" -> "supreme-isthmus-v2-1"
export function mapSlug(map: string): string {
  return map
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// The SMF's minimap is square whatever the map's proportions: it is drawn at the map's.
export function mapThumb(smf: Uint8Array): Uint8Array {
  const map = readSmf(smf);
  const level = map.minimap[0];
  if (!level) throw new Error("the map has no minimap");
  const size = fitIn(map.width, map.height, THUMB_BOX);
  const rgb = resample(decodeBc1(level), size.width, size.height);
  return rgbJpeg(size, rgb, THUMB_QUALITY);
}

/** An RGB picture as a JPEG. */
export function rgbJpeg(size: Size, rgb: Uint8Array, quality: number): Uint8Array {
  const rgba = new Uint8Array((rgb.length / 3) * 4).fill(255);
  for (let i = 0; i < rgb.length / 3; i++) rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  return new Uint8Array(jpeg.encode({ ...size, data: rgba }, quality).data);
}

// The minimap's levels, one after the other, compressed for a `.br` file.
export function minimapFile(smf: Uint8Array): Uint8Array {
  const levels = readSmf(smf).minimap;
  const bytes = new Uint8Array(levels.reduce((n, l) => n + l.data.length, 0));
  let at = 0;
  for (const l of levels) {
    bytes.set(l.data, at);
    at += l.data.length;
  }
  return brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
}
