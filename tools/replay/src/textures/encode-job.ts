// What one encoding process does with one image: its blocks in a format and,
// if asked, the squared errors per channel of the blocks decoded again.
import type { RgbaImage, TextureFormat } from "../../../../renderer/ts/assets/src/index.ts";
import { type Encoders, encodeLevel } from "./encoders.ts";
import { squaredErrors } from "./images.ts";

export interface ImageJob {
  image: RgbaImage;
  format: TextureFormat;
  rgbOnly: boolean;
  /** Measure the error (decode the blocks again). */
  measure: boolean;
}

export interface ImageResult {
  blocks: Uint8Array;
  /** Squared differences per channel, summed; null unless measured. */
  squares: number[] | null;
}

export function encodeImage(enc: Encoders, job: ImageJob): ImageResult {
  const { image, format, rgbOnly, measure } = job;
  const encoded = encodeLevel(enc, image, format, { rgbOnly, decode: measure });
  const squares = encoded.decoded ? squaredErrors(image, encoded.decoded) : null;
  return { blocks: new Uint8Array(encoded.blocks), squares };
}
