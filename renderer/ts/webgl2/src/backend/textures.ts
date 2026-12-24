// Textures for WebGL2: the renderer's TextureData (RGBA8 or BC levels), array
// textures (the ground's tiles and splat normals), sampler objects (WebGPU's
// samplers: filtering, wrapping and anisotropy set apart from the texture),
// and float data textures standing in for WebGPU's storage buffers.
import {
  levelRegion,
  type TextureData,
  type TextureLevelData,
  type TileArray,
  textureSize,
  tileShape,
} from "../../../scene/dist/index.js";
import { withoutBgra } from "./bgra.ts";
import { GL_RGBA8, type GlFormat, glFormat } from "./formats.ts";

export interface GlCaps {
  s3tc: boolean;
  /** WEBGL_compressed_texture_astc (LDR) and WEBGL_compressed_texture_etc. */
  astc: boolean;
  etc2: boolean;
  anisotropy: number; // the most the device offers (1: none)
}

const RGBA8: GlFormat = { internalFormat: GL_RGBA8, compressed: false };
const TEXTURE_MAX_ANISOTROPY = 0x84fe; // EXT_texture_filter_anisotropic

/** What this context can take: BC through s3tc, ASTC, ETC2, anisotropic filtering. */
export function glCaps(gl: WebGL2RenderingContext): GlCaps {
  const has = (name: string) => gl.getExtension(name) !== null;
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const anisotropy = aniso ? (gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1;
  return {
    s3tc: has("WEBGL_compressed_texture_s3tc"),
    astc: has("WEBGL_compressed_texture_astc"),
    etc2: has("WEBGL_compressed_texture_etc"),
    anisotropy,
  };
}

function formatOf(caps: GlCaps, format: string): GlFormat {
  const gl = glFormat(format, caps);
  if (!gl) throw new Error(`WebGL2 cannot take ${format} here`);
  return gl;
}

/** Uploads every level of `texture` (sampled through a sampler object). */
export function uploadTexture(
  gl: WebGL2RenderingContext,
  caps: GlCaps,
  given: TextureData,
): WebGLTexture {
  const texture = withoutBgra(given);
  const format = formatOf(caps, texture.format);
  const size = textureSize(texture);
  const gpu = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, gpu);
  gl.texStorage2D(gl.TEXTURE_2D, texture.levels.length, format.internalFormat, ...size);
  texture.levels.forEach((level, mip) => {
    const region = regionOf(texture, format, level, size, mip);
    writeLevel(gl, gl.TEXTURE_2D, format, mip, level, -1, region);
  });
  return gpu;
}

/** Textures of one size and format as the layers of one array texture. */
export function uploadArrayTexture(
  gl: WebGL2RenderingContext,
  caps: GlCaps,
  given: readonly TextureData[],
): WebGLTexture {
  const layers = given.map(withoutBgra);
  const [first] = layers;
  if (!first?.levels[0]) throw new Error("an array texture without layers");
  const format = formatOf(caps, first.format);
  const gpu = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, gpu);
  const { length } = first.levels;
  const size = textureSize(first);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, length, format.internalFormat, ...size, layers.length);
  layers.forEach((layer, z) => {
    layer.levels.forEach((level, mip) => {
      const region = regionOf(layer, format, level, size, mip);
      writeLevel(gl, gl.TEXTURE_2D_ARRAY, format, mip, level, z, region);
    });
  });
  return gpu;
}

/** An RGBA8 array texture of `layers` layers, `side` texels a side, with every mip level, repeated. */
export function layeredTexture(
  gl: WebGL2RenderingContext,
  side: number,
  layers: number,
): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(side) + 1, gl.RGBA8, side, side, layers);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return texture;
}

/** Writes every level of one layer of a layeredTexture. */
export function writeLayer(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  layer: number,
  { levels }: TextureData,
): void {
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  for (const [mip, level] of levels.entries())
    writeLevel(gl, gl.TEXTURE_2D_ARRAY, RGBA8, mip, level, layer, [level.width, level.height]);
}

// The region a level fills in level `mip` of a texture of `size`: a compressed level's
// whole blocks (texture-data.ts levelRegion), another level's texels.
function regionOf(
  texture: TextureData,
  format: GlFormat,
  level: TextureLevelData,
  size: [number, number],
  mip: number,
): [number, number] {
  if (format.compressed) return levelRegion(texture.format, level, size, mip);
  return [Math.max(1, level.width), Math.max(1, level.height)];
}

// One level of a 2D texture (layer -1) or of a layer of an array texture, into `region`.
function writeLevel(
  gl: WebGL2RenderingContext,
  target: number,
  format: GlFormat,
  mip: number,
  level: TextureLevelData,
  layer: number,
  [w, h]: [number, number],
): void {
  if (format.compressed) {
    if (layer < 0)
      gl.compressedTexSubImage2D(target, mip, 0, 0, w, h, format.internalFormat, level.data);
    else
      gl.compressedTexSubImage3D(
        target,
        mip,
        0,
        0,
        layer,
        w,
        h,
        1,
        format.internalFormat,
        level.data,
      );
    return;
  }
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, level.bytesPerRow / 4);
  if (layer < 0) gl.texSubImage2D(target, mip, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, level.data);
  else gl.texSubImage3D(target, mip, 0, 0, layer, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, level.data);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
}

/** The ground's tiles (pages, every page's blocks per mip: BC1, or the phone set's) as an array texture. */
export function uploadTiles(
  gl: WebGL2RenderingContext,
  caps: GlCaps,
  tiles: TileArray,
): WebGLTexture {
  const layers = tiles.pagesX * tiles.pagesZ;
  const { format: name, size } = tileShape(tiles);
  const format = formatOf(caps, name).internalFormat;
  const gpu = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, gpu);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, tiles.levels.length, format, size, size, layers);
  tiles.levels.forEach((data, mip) => {
    const texels = Math.max(1, size >> mip);
    gl.compressedTexSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      mip,
      0,
      0,
      0,
      texels,
      texels,
      layers,
      format,
      data,
    );
  });
  return gpu;
}

/** A white 1x1 texture (2D, or an array of `layers` layers). */
export function whiteTexture(gl: WebGL2RenderingContext, layers = 0): WebGLTexture {
  const texture = gl.createTexture();
  const white = new Uint8Array(4 * Math.max(1, layers)).fill(255);
  if (layers === 0) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, white);
    return texture;
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1, 1, layers);
  gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, layers, gl.RGBA, gl.UNSIGNED_BYTE, white);
  return texture;
}

/** WebGPU's linear sampler with mipmaps: wrapping or clamped, with this much anisotropy. */
export function linearSampler(
  gl: WebGL2RenderingContext,
  caps: GlCaps,
  { repeat, anisotropy = 1 }: { repeat: boolean; anisotropy?: number },
): WebGLSampler {
  const sampler = gl.createSampler();
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, wrap);
  gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, wrap);
  gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const most = Math.min(anisotropy, caps.anisotropy);
  if (most > 1) gl.samplerParameterf(sampler, TEXTURE_MAX_ANISOTROPY, most);
  return sampler;
}

/** A float data texture (RGBA32F or R32F), read with texelFetch only: no filtering. */
export function dataTexture(
  gl: WebGL2RenderingContext,
  channels: 1 | 4,
  width: number,
  height: number,
  data: Float32Array | null = null,
): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, channels === 4 ? gl.RGBA32F : gl.R32F, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  if (data) writeRows(gl, texture, channels, width, 0, height, data, 0);
  return texture;
}

/** Writes rows first .. first + count of a data texture from `data` (starting at float `from`). */
export function writeRows(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  channels: 1 | 4,
  width: number,
  first: number,
  count: number,
  data: Float32Array,
  from: number,
): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  const format = channels === 4 ? gl.RGBA : gl.RED;
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, first, width, count, format, gl.FLOAT, data, from);
}

/** An integer texture of bytes (R8UI: the view's grid), read with texelFetch. */
export function byteTexture(gl: WebGL2RenderingContext, width: number, height: number) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8UI, Math.max(1, width), Math.max(1, height));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return texture;
}

/** Writes `bytes` (rows of `width`) into a byte texture. */
export function writeBytes(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  width: number,
  height: number,
  bytes: Uint8Array,
): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED_INTEGER, gl.UNSIGNED_BYTE, bytes);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
}

/** A filtered two-channel signed texture (RG8_SNORM) from `bytes`, rows of `width` texels. */
export function signedPairTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  bytes: Int8Array,
): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8_SNORM, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RG, gl.BYTE, bytes);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  return texture;
}
