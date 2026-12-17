import { bcDecoder, type DecodedLevel } from "./bc.ts";
import type { DdsTexture } from "./dds.ts";
import { AssetError } from "./errors.ts";
import { flipRows, mipChain, type RgbaImage, type RgbaLevel } from "./rgba.ts";
import { FORMAT_INFO, type TextureFormat, type TextureLevel } from "./texture.ts";
import { readTga } from "./tga.ts";

/** A texture as `writeTexture` takes it: a WebGPU format and its levels. */
interface UploadTexture {
  format: TextureFormat;
  levels: (TextureLevel | DecodedLevel | RgbaLevel)[];
}

interface UploadOptions {
  /** The device has `texture-compression-bc`. */
  bc: boolean;
  /** Decoded textures keep only the levels no larger than this. */
  maxDecodedSize: number;
}

/**
 * A DDS file as a GPU takes it: block-compressed levels as stored when the device
 * has BC (and the size is whole blocks, as WebGPU requires), else decoded to
 * RGBA8 without the levels above `maxDecodedSize`. Rows stay in the file's order.
 */
export function ddsForUpload(dds: DdsTexture, options: UploadOptions): UploadTexture {
  if (dds.faceCount !== 1) throw new AssetError("DDS: a cube map where a 2D texture is needed");
  const info = FORMAT_INFO[dds.format];
  if (info.needsExpansion) throw new AssetError(`DDS: ${dds.format} needs expanding first`);
  const whole = dds.width % 4 === 0 && dds.height % 4 === 0;
  if (!info.needsBc || (options.bc && whole)) return { format: dds.format, levels: dds.levels };
  const decode = bcDecoder(dds.format);
  if (!decode) throw new AssetError(`DDS: no decoder for ${dds.format}`);
  const levels = dds.levels.filter((l) => Math.max(l.width, l.height) <= options.maxDecodedSize);
  return {
    format: "rgba8unorm",
    levels: (levels.length > 0 ? levels : dds.levels.slice(-1)).map(decode),
  };
}

/**
 * An image with its top row first as a GPU takes a DDS file's rows: flipped
 * (the engine flips DDS files on load but not other images, so a model's
 * texture coordinates address a DDS file upside down), with mips.
 */
export function imageForUpload(image: RgbaImage): UploadTexture {
  return { format: "rgba8unorm", levels: mipChain(flipRows(image)) };
}

/**
 * A TGA file as `imageForUpload` makes its image (rows flipped, with mips), but
 * with the rows written where they end up: the decoder is asked for the bottom
 * row first, so that no array is made for the oriented image and none for its flip.
 */
export function tgaForUpload(bytes: Uint8Array): UploadTexture {
  return { format: "rgba8unorm", levels: mipChain(readTga(bytes, "bottom-first")) };
}
