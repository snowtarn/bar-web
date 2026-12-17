// A texture's variants in one phone format: its levels (per layer) encoded once
// in the encoding processes, each size a KTX2 file of the levels it takes (half
// is full without level 0, so both share the encoded levels), with what it
// costs and its error against the source.
import {
  FORMAT_INFO,
  type PhoneVariant,
  type RgbaImage,
  type TextureFormat,
  type TextureSize,
  writeKtx2,
} from "../../../../renderer/ts/assets/src/index.ts";
import type { EncodePool } from "./encode-pool.ts";
import { psnrOf } from "./images.ts";
import type { Layers } from "./sources.ts";
import { stripOf, stripRows } from "./strips.ts";

/** About this many pixels per call of an encoder (a quarter to a half second of one core). */
export const STRIP_PIXELS = 1 << 18;

export interface Made {
  file: Uint8Array;
  variant: Omit<PhoneVariant, "url" | "bytes">;
}

/** A level's blocks over every layer, and its error sums if measured. */
interface EncodedLevel {
  data: Uint8Array;
  squares: number[] | null;
}

/** The first level a size takes: half drops level 0 (unless it is the only one). */
export function firstLevel(layers: Layers, size: TextureSize): number {
  return size === "half" && (layers[0] as RgbaImage[]).length > 1 ? 1 : 0;
}

/** Whether a texture of this size can be made in `format` (WebGPU: whole blocks at level 0). */
export function fits(format: TextureFormat, width: number, height: number): boolean {
  const { blockSize } = FORMAT_INFO[format];
  return width % blockSize === 0 && height % blockSize === 0;
}

// One image's blocks, encoded in strips by the pool's processes and joined; its error sums.
async function encodeImage(
  pool: EncodePool,
  image: RgbaImage,
  format: TextureFormat,
  rgbOnly: boolean,
  measure: boolean,
): Promise<EncodedLevel> {
  const rows = stripRows(image.width, image.height, FORMAT_INFO[format].blockSize, STRIP_PIXELS);
  const strips = await Promise.all(
    rows.map((r) => pool.encode(() => ({ image: stripOf(image, r), format, rgbOnly, measure }))),
  );
  return { data: Buffer.concat(strips.map((s) => s.blocks)), squares: sumSquares(strips) };
}

function sumSquares(parts: { squares: number[] | null }[]): number[] | null {
  if (parts.some((p) => !p.squares)) return null;
  return parts.reduce((sum, p) => sum.map((s, c) => s + (p.squares as number[])[c]), [0, 0, 0, 0]);
}

// Every layer of one level, in layer order.
async function encodeLevel(
  pool: EncodePool,
  layers: Layers,
  mip: number,
  format: TextureFormat,
  rgbOnly: boolean,
  measure: boolean,
): Promise<EncodedLevel> {
  const images = layers.map((levels) => levels[mip] as RgbaImage);
  const encoded = await Promise.all(
    images.map((image) => encodeImage(pool, image, format, rgbOnly, measure)),
  );
  return { data: Buffer.concat(encoded.map((e) => e.data)), squares: sumSquares(encoded) };
}

// The sizes that fit the format, with their first level.
function sizesThatFit(layers: Layers, format: TextureFormat, sizes: TextureSize[]) {
  return sizes.flatMap((size) => {
    const first = firstLevel(layers, size);
    const top = (layers[0] as RgbaImage[])[first] as RgbaImage;
    return fits(format, top.width, top.height) ? [{ size, first, top }] : [];
  });
}

/**
 * The variants of `layers` in `format`, one per size in order; null for a size that does
 * not fit the format. Each level is encoded once; the error is measured at each size's first level.
 */
export async function makeVariants(
  pool: EncodePool,
  layers: Layers,
  format: TextureFormat,
  sizes: TextureSize[],
  rgbOnly: boolean,
): Promise<(Made | null)[]> {
  const chosen = sizesThatFit(layers, format, sizes);
  if (chosen.length === 0) return sizes.map(() => null);
  const count = (layers[0] as RgbaImage[]).length;
  const from = Math.min(...chosen.map((c) => c.first));
  const measured = new Set(chosen.map((c) => c.first));
  const mips = Array.from({ length: count - from }, (_, i) => from + i);
  const encoded = await Promise.all(
    mips.map((mip) => encodeLevel(pool, layers, mip, format, rgbOnly, measured.has(mip))),
  );
  const levelAt = (mip: number) => encoded[mip - from] as EncodedLevel;
  return sizes.map((size) => {
    const c = chosen.find((x) => x.size === size);
    return c
      ? variantOf(format, size, c.top, layers.length, mips.slice(c.first - from).map(levelAt))
      : null;
  });
}

function variantOf(
  format: TextureFormat,
  size: TextureSize,
  top: RgbaImage,
  layerCount: number,
  levels: EncodedLevel[],
): Made {
  const data = levels.map((l) => l.data);
  const file = writeKtx2(format, top.width, top.height, layerCount, data);
  const gpuBytes = data.reduce((n, l) => n + l.length, 0);
  const squares = (levels[0] as EncodedLevel).squares as number[];
  const psnr = psnrOf(squares, top.width * top.height * layerCount);
  const shape = { width: top.width, height: top.height, layers: layerCount, levels: data.length };
  return { file, variant: { format, size, ...shape, gpuBytes, psnr } };
}
