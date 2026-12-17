// Textures as the renderer takes them: block-compressed levels as the files
// store them, or RGBA8 levels. Plain data; each backend uploads them
// (textures.ts on WebGPU). The format is named as WebGPU names formats.

export interface TextureLevelData {
  width: number;
  height: number;
  data: Uint8Array;
  bytesPerRow: number;
  rowsPerImage: number;
}

export interface TextureData {
  format: GPUTextureFormat;
  levels: TextureLevelData[];
}

/** A format's block: texels a side and bytes (1 x 1 and 4 bytes for RGBA8). */
export interface Block {
  width: number;
  height: number;
  bytes: number;
}

const EIGHT_BYTE_BLOCKS = /^(bc1|bc4|etc2-rgb8unorm|etc2-rgb8a1|eac-r11)/;

export function blockOf(format: GPUTextureFormat): Block {
  const astc = /^astc-(\d+)x(\d+)/.exec(format);
  if (astc) return { width: Number(astc[1]), height: Number(astc[2]), bytes: 16 };
  if (/^(bc|etc2|eac)/.test(format))
    return { width: 4, height: 4, bytes: EIGHT_BYTE_BLOCKS.test(format) ? 8 : 16 };
  return { width: 1, height: 1, bytes: 4 };
}

/** Bytes the levels take on the GPU (as stored: whole blocks, no row padding). */
export function textureBytes(texture: TextureData): number {
  return texture.levels.reduce((sum, level) => sum + level.bytesPerRow * level.rowsPerImage, 0);
}

/**
 * The extent to copy for a level: its size, rounded up to whole blocks for a
 * block-compressed format (levels smaller than a block are stored as one block,
 * which WebGPU accepts as the level's physical size).
 */
export function copyExtent(
  format: GPUTextureFormat,
  level: Pick<TextureLevelData, "width" | "height">,
): [number, number] {
  const block = blockOf(format);
  const width = Math.max(level.width, 1);
  const height = Math.max(level.height, 1);
  return [
    Math.ceil(width / block.width) * block.width,
    Math.ceil(height / block.height) * block.height,
  ];
}

/**
 * The size to create a texture at: its first level's, rounded up to whole blocks. A GPU
 * takes a block-compressed texture only at a size of whole blocks, and a file's level can
 * be another (a 12,288 x 8,196 map normals texture's second level is 6,144 x 4,098). Its
 * blocks already hold the rounded size, so the texture is drawn a texel or two larger at
 * the far edges, which no picture shows.
 */
export function textureSize(texture: TextureData): [number, number] {
  const [first] = texture.levels;
  if (!first) throw new Error("a texture without levels");
  return copyExtent(texture.format, first);
}

/** A level's size in a texture of `size` (halved per level, at least 1). */
export function levelSize(size: readonly [number, number], mip: number): [number, number] {
  return [Math.max(1, size[0] >> mip), Math.max(1, size[1] >> mip)];
}

/**
 * The region of level `mip` of a texture of `size` that a level's blocks fill, as WebGL
 * takes it: whole blocks, but no larger than the level (WebGPU takes copyExtent's, up to
 * the level's whole blocks). The texture's level is never smaller than the file's.
 */
export function levelRegion(
  format: GPUTextureFormat,
  level: Pick<TextureLevelData, "width" | "height">,
  size: readonly [number, number],
  mip: number,
): [number, number] {
  const [width, height] = copyExtent(format, level);
  const [levelWidth, levelHeight] = levelSize(size, mip);
  return [Math.min(width, levelWidth), Math.min(height, levelHeight)];
}

/** A 1x1 RGBA texture of one colour (0..255 per channel). */
export function solidTexture(rgba: readonly [number, number, number, number]): TextureData {
  return {
    format: "rgba8unorm",
    levels: [{ width: 1, height: 1, data: Uint8Array.from(rgba), bytesPerRow: 4, rowsPerImage: 1 }],
  };
}
