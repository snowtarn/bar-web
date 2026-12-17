// The renderer's texture formats (TextureData.format, WebGPU's names) as WebGL2
// takes them: RGBA8 in the core, BC1 to BC3 through WEBGL_compressed_texture_s3tc,
// and the phone set's ASTC through WEBGL_compressed_texture_astc and
// ETC2 through WEBGL_compressed_texture_etc.

/** What a format needs on the GL side. */
export interface GlFormat {
  internalFormat: number;
  /** Block-compressed: uploaded with compressedTexImage2D. */
  compressed: boolean;
}

/** The compressed families this context takes (backend/textures.ts GlCaps). */
interface GlCompression {
  s3tc: boolean;
  astc?: boolean;
  etc2?: boolean;
}

// The GL enums (WebGL2 core and the extensions'), as numbers so that this
// module runs without a GL context.
export const GL_RGBA8 = 0x8058;
export const GL_COMPRESSED_RGBA_S3TC_DXT1 = 0x83f1;
const GL_COMPRESSED_RGBA_S3TC_DXT3 = 0x83f2;
export const GL_COMPRESSED_RGBA_S3TC_DXT5 = 0x83f3;
const GL_COMPRESSED_RGBA_ASTC_4x4 = 0x93b0;
export const GL_COMPRESSED_RGBA_ASTC_8x8 = 0x93b7;
export const GL_COMPRESSED_RGB8_ETC2 = 0x9274;
const GL_COMPRESSED_RGBA8_ETC2_EAC = 0x9278;

const COMPRESSED: Record<string, { family: keyof GlCompression; internalFormat: number }> = {
  "bc1-rgba-unorm": { family: "s3tc", internalFormat: GL_COMPRESSED_RGBA_S3TC_DXT1 },
  "bc2-rgba-unorm": { family: "s3tc", internalFormat: GL_COMPRESSED_RGBA_S3TC_DXT3 },
  "bc3-rgba-unorm": { family: "s3tc", internalFormat: GL_COMPRESSED_RGBA_S3TC_DXT5 },
  "astc-4x4-unorm": { family: "astc", internalFormat: GL_COMPRESSED_RGBA_ASTC_4x4 },
  "astc-8x8-unorm": { family: "astc", internalFormat: GL_COMPRESSED_RGBA_ASTC_8x8 },
  "etc2-rgb8unorm": { family: "etc2", internalFormat: GL_COMPRESSED_RGB8_ETC2 },
  "etc2-rgba8unorm": { family: "etc2", internalFormat: GL_COMPRESSED_RGBA8_ETC2_EAC },
};

/** The GL format of `format`, or null if this context cannot take it (whether it has the extension). */
export function glFormat(format: string, caps: GlCompression): GlFormat | null {
  if (format === "rgba8unorm") return { internalFormat: GL_RGBA8, compressed: false };
  const compressed = COMPRESSED[format];
  if (!compressed || !caps[compressed.family]) return null;
  return { internalFormat: compressed.internalFormat, compressed: true };
}
