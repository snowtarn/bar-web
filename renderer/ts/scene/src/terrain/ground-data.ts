// The ground's textures beyond the minimap as plain data (the render
// interface's ground record names them; the page reads and arranges them), and the
// ground uniforms the terrain shader reads (webgpu's shaders/terrain.wgsl `struct Ground`).
import type { GroundRecord } from "../reader/records.ts";
import { type TextureData, textureBytes } from "./texture-data.ts";

/** The tiles as pages (renderer/ts/assets tilePages): per mip, every page's blocks. */
export interface TileArray {
  pagesX: number;
  pagesZ: number;
  /** Elmos a side of a page (32 a tile): its texels at the tiles' own resolution. */
  pageTexels: number;
  levels: Uint8Array[];
  /** The blocks' format (default TILE_FORMAT, BC1 as the SMT files store them). */
  format?: GPUTextureFormat;
  /** Texels a side of level 0 (default pageTexels; the phone set's half size: half of it). */
  size?: number;
}

export interface GroundTextures {
  record: GroundRecord;
  tiles: TileArray | null;
  distribution: TextureData | null;
  /** Four textures of one size and format, in the record's order. */
  splatNormals: TextureData[] | null;
  blendNormals: TextureData | null;
  /** The sun's highlight over the map: colour (RGB) and exponent (A × 16). */
  specular: TextureData | null;
  /** The file's first row is the map's far edge (z = map height): DDS files, which the engine flips. */
  flipDistribution: boolean;
  flipBlendNormals: boolean;
  flipSpecular: boolean;
}

/**
 * Ground uniforms: 9 vec4 (flags, flips, pages, splat scales and multipliers,
 * ground light, specular colour, the specular texture's presence and flip).
 */
export const GROUND_UNIFORM_BYTES = 144;
/** The tiles' format (BC1, as the SMT files store them). */
export const TILE_FORMAT = "bc1-rgba-unorm";

/** The tiles' format and the texels a side of their level 0. */
export function tileShape(tiles: TileArray): { format: GPUTextureFormat; size: number } {
  return { format: tiles.format ?? TILE_FORMAT, size: tiles.size ?? tiles.pageTexels };
}

/** The uniform block's words for `ground` (see `struct Ground` in webgpu's shaders/terrain.wgsl). */
export function groundUniforms(ground: GroundTextures | null): ArrayBuffer {
  const bytes = new ArrayBuffer(GROUND_UNIFORM_BYTES);
  const u32 = new Uint32Array(bytes);
  const f32 = new Float32Array(bytes);
  if (!ground) return bytes;
  const { record, tiles } = ground;
  const has = (t: unknown) => (t ? 1 : 0);
  u32.set([has(tiles), has(ground.splatNormals && ground.distribution), has(ground.blendNormals)]);
  u32[3] = record.diffuseAlpha ? 1 : 0;
  u32.set([ground.flipDistribution ? 1 : 0, ground.flipBlendNormals ? 1 : 0], 4);
  if (tiles) f32.set([tiles.pagesX, tiles.pagesZ, tiles.pageTexels, tiles.levels.length], 8);
  f32.set(record.splatScales, 12);
  f32.set(record.splatMults, 16);
  f32.set(record.ambient, 20);
  f32.set(record.diffuse, 24);
  f32.set(record.specular, 28);
  u32.set([has(ground.specular), ground.flipSpecular ? 1 : 0], 32);
  return bytes;
}

/**
 * What a backend keeps of the ground once its textures are uploaded: the
 * uniform words (so that switching the ground off and on needs no pixels), not
 * the ground itself, whose tiles and textures are tens of MB of CPU copies.
 */
export class GroundBlock {
  private words = groundUniforms(null);
  private readonly none = groundUniforms(null);

  set(ground: GroundTextures | null): void {
    this.words = groundUniforms(ground);
  }

  /** The uniform words to write: the ground's, or the empty ones while it is off. */
  bytes(on: boolean): ArrayBuffer {
    return on ? this.words : this.none;
  }
}

/** Bytes the textures take on the GPU (as stored, without row padding). */
export function groundBytes(ground: GroundTextures): number {
  const tiles = ground.tiles?.levels.reduce((n, l) => n + l.length, 0) ?? 0;
  const textures = [
    ground.distribution,
    ground.blendNormals,
    ground.specular,
    ...(ground.splatNormals ?? []),
  ];
  return tiles + textures.reduce((n, t) => n + (t ? textureBytes(t) : 0), 0);
}
