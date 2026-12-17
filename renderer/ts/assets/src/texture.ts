/** Texture formats the readers report, named as WebGPU names them where it has the format. */
export type TextureFormat =
  | "bc1-rgba-unorm"
  | "bc2-rgba-unorm"
  | "bc3-rgba-unorm"
  | "bc4-r-unorm"
  | "bc5-rg-unorm"
  | "bc7-rgba-unorm"
  | "rgba8unorm"
  | "bgra8unorm"
  /** The phone set's formats (tools/replay/src/textures), in KTX2 files. */
  | "astc-4x4-unorm"
  | "astc-8x8-unorm"
  | "etc2-rgb8unorm"
  | "etc2-rgba8unorm"
  /** 24 bits per pixel, no GPU format: needs expanding to 4 channels before upload. */
  | "rgb8"
  | "bgr8";

interface FormatInfo {
  /** Texels per block edge: 4 or 8 for block compressed formats, 1 otherwise. */
  blockSize: number;
  /** Bytes per block (per texel when `blockSize` is 1). */
  blockBytes: number;
  /** True when a GPU needs the texture-compression-bc feature to sample the format. */
  needsBc: boolean;
  /** True when no WebGPU format matches and the texels must be rewritten first. */
  needsExpansion: boolean;
  /** The block compression family a GPU must support to sample the format (null: none). */
  compression: Compression | null;
}

export type Compression = "bc" | "astc" | "etc2";

const block = (compression: Compression, blockSize: number, blockBytes: number): FormatInfo => ({
  blockSize,
  blockBytes,
  needsBc: compression === "bc",
  needsExpansion: false,
  compression,
});
const plain = (bytes: number, needsExpansion = false): FormatInfo => ({
  blockSize: 1,
  blockBytes: bytes,
  needsBc: false,
  needsExpansion,
  compression: null,
});

export const FORMAT_INFO: Record<TextureFormat, FormatInfo> = {
  "bc1-rgba-unorm": block("bc", 4, 8),
  "bc2-rgba-unorm": block("bc", 4, 16),
  "bc3-rgba-unorm": block("bc", 4, 16),
  "bc4-r-unorm": block("bc", 4, 8),
  "bc5-rg-unorm": block("bc", 4, 16),
  "bc7-rgba-unorm": block("bc", 4, 16),
  rgba8unorm: plain(4),
  bgra8unorm: plain(4),
  rgb8: plain(3, true),
  bgr8: plain(3, true),
  "astc-4x4-unorm": block("astc", 4, 16),
  "astc-8x8-unorm": block("astc", 8, 16),
  "etc2-rgb8unorm": block("etc2", 4, 8),
  "etc2-rgba8unorm": block("etc2", 4, 16),
};

/** One mip level (of one cube face) as bytes ready for `writeTexture`. */
export interface TextureLevel {
  face: number;
  mip: number;
  /** Texel size of the level (at least 1). */
  width: number;
  height: number;
  /** Where the bytes start in the file the level was read from. */
  offset: number;
  byteLength: number;
  /** For `writeTexture`: bytes per row of blocks, and rows of blocks per image. */
  bytesPerRow: number;
  rowsPerImage: number;
  /** A view into the file's bytes, not a copy. */
  data: Uint8Array;
}

/** Size of one level in blocks (or texels for uncompressed formats). */
export function levelLayout(
  format: TextureFormat,
  width: number,
  height: number,
): { bytesPerRow: number; rowsPerImage: number; byteLength: number } {
  const { blockSize, blockBytes } = FORMAT_INFO[format];
  const bytesPerRow = Math.ceil(width / blockSize) * blockBytes;
  const rowsPerImage = Math.ceil(height / blockSize);
  return { bytesPerRow, rowsPerImage, byteLength: bytesPerRow * rowsPerImage };
}

/** Number of levels in a full mip chain down to 1x1. */
export function fullMipCount(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height))) + 1;
}
