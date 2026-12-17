import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";
import { fullMipCount, levelLayout, type TextureFormat, type TextureLevel } from "./texture.ts";

const MAGIC = 0x20534444; // "DDS "
const HEADER_SIZE = 128;
const DX10_HEADER_SIZE = 20;
const MAX_SIZE = 65536;

const FLAG_MIPMAPCOUNT = 0x20000;
const PF_FOURCC = 0x4;
const CAPS2_CUBEMAP = 0x200;
const CAPS2_ALL_FACES = 0xfc00;
const CAPS2_VOLUME = 0x200000;

export interface DdsTexture {
  format: TextureFormat;
  width: number;
  height: number;
  mipLevelCount: number;
  /** 1, or 6 for a cube map (faces in the order +X -X +Y -Y +Z -Z). */
  faceCount: number;
  /** All faces, face-major then mip order, which is also the order in the file. */
  levels: TextureLevel[];
  /** Bytes of texel data, excluding the header. */
  dataBytes: number;
}

const fourCC = (text: string): number =>
  [...text].reduce((value, char, i) => value | (char.charCodeAt(0) << (8 * i)), 0);

const FOURCC_FORMATS = new Map<number, TextureFormat>([
  [fourCC("DXT1"), "bc1-rgba-unorm"],
  [fourCC("DXT3"), "bc2-rgba-unorm"],
  [fourCC("DXT5"), "bc3-rgba-unorm"],
  [fourCC("ATI1"), "bc4-r-unorm"],
  [fourCC("BC4U"), "bc4-r-unorm"],
  [fourCC("ATI2"), "bc5-rg-unorm"],
  [fourCC("BC5U"), "bc5-rg-unorm"],
]);

// DXGI_FORMAT values stored in the optional DX10 header.
const DXGI_FORMATS = new Map<number, TextureFormat>([
  [28, "rgba8unorm"],
  [71, "bc1-rgba-unorm"],
  [74, "bc2-rgba-unorm"],
  [77, "bc3-rgba-unorm"],
  [80, "bc4-r-unorm"],
  [83, "bc5-rg-unorm"],
  [87, "bgra8unorm"],
  [98, "bc7-rgba-unorm"],
]);

/** Parse a DDS file: header, format and the byte range of every mip level. */
export function readDds(bytes: Uint8Array): DdsTexture {
  const reader = new ByteReader(bytes, "DDS");
  if (reader.length < HEADER_SIZE || reader.u32(0, "magic") !== MAGIC) {
    throw new AssetError("DDS: not a DDS file (bad magic or too short)");
  }
  if (reader.u32(4, "header size") !== 124 || reader.u32(76, "pixel format size") !== 32) {
    throw new AssetError("DDS: unexpected header size");
  }
  const width = reader.u32(16, "width");
  const height = reader.u32(12, "height");
  if (width < 1 || height < 1 || width > MAX_SIZE || height > MAX_SIZE) {
    throw new AssetError(`DDS: unsupported size ${width}x${height}`);
  }
  const caps2 = reader.u32(112, "caps2");
  if (caps2 & CAPS2_VOLUME) {
    throw new AssetError("DDS: volume textures are not supported");
  }
  const { format, headerSize } = readFormat(reader);
  const mipLevelCount = readMipCount(reader, width, height);
  const faceCount = readFaceCount(caps2);
  const levels = layoutLevels(
    reader,
    { format, width, height, mipLevelCount, faceCount },
    headerSize,
  );
  const dataBytes = levels.reduce((sum, level) => sum + level.byteLength, 0);
  return { format, width, height, mipLevelCount, faceCount, levels, dataBytes };
}

function readFormat(reader: ByteReader): { format: TextureFormat; headerSize: number } {
  const flags = reader.u32(80, "pixel format flags");
  if (!(flags & PF_FOURCC)) {
    return { format: uncompressedFormat(reader), headerSize: HEADER_SIZE };
  }
  const code = reader.u32(84, "fourCC");
  if (code === fourCC("DX10")) {
    const dxgi = reader.u32(HEADER_SIZE, "DXGI format");
    const format = DXGI_FORMATS.get(dxgi);
    if (format === undefined || reader.u32(HEADER_SIZE + 12, "array size") > 1) {
      throw new AssetError(`DDS: unsupported DX10 format ${dxgi} or texture array`);
    }
    reader.check(0, HEADER_SIZE + DX10_HEADER_SIZE, "DX10 header");
    return { format, headerSize: HEADER_SIZE + DX10_HEADER_SIZE };
  }
  const format = FOURCC_FORMATS.get(code);
  if (format === undefined) {
    throw new AssetError(`DDS: unsupported fourCC 0x${code.toString(16)}`);
  }
  return { format, headerSize: HEADER_SIZE };
}

/** 24 and 32 bit RGB(A) formats, identified by their channel masks. */
function uncompressedFormat(reader: ByteReader): TextureFormat {
  const bits = reader.u32(88, "bits per pixel");
  const red = reader.u32(92, "red mask");
  const green = reader.u32(96, "green mask");
  const blue = reader.u32(100, "blue mask");
  if (green === 0xff00 && bits === 32 && blue === 0xff && red === 0xff0000) {
    return "bgra8unorm";
  }
  if (green === 0xff00 && bits === 32 && red === 0xff && blue === 0xff0000) {
    return "rgba8unorm";
  }
  if (green === 0xff00 && bits === 24 && blue === 0xff && red === 0xff0000) {
    return "bgr8";
  }
  if (green === 0xff00 && bits === 24 && red === 0xff && blue === 0xff0000) {
    return "rgb8";
  }
  throw new AssetError(
    `DDS: unsupported uncompressed format (${bits} bits, masks ${red} ${green} ${blue})`,
  );
}

function readMipCount(reader: ByteReader, width: number, height: number): number {
  const hasCount = reader.u32(8, "flags") & FLAG_MIPMAPCOUNT;
  const count = hasCount ? Math.max(1, reader.u32(28, "mip count")) : 1;
  if (count > fullMipCount(width, height)) {
    throw new AssetError(`DDS: ${count} mip levels is too many for ${width}x${height}`);
  }
  return count;
}

function readFaceCount(caps2: number): number {
  if (!(caps2 & CAPS2_CUBEMAP)) {
    return 1;
  }
  if ((caps2 & CAPS2_ALL_FACES) !== CAPS2_ALL_FACES) {
    throw new AssetError("DDS: cube map without all six faces");
  }
  return 6;
}

interface Shape {
  format: TextureFormat;
  width: number;
  height: number;
  mipLevelCount: number;
  faceCount: number;
}

function layoutLevels(reader: ByteReader, shape: Shape, start: number): TextureLevel[] {
  const levels: TextureLevel[] = [];
  let offset = start;
  for (let face = 0; face < shape.faceCount; face++) {
    for (let mip = 0; mip < shape.mipLevelCount; mip++) {
      const width = Math.max(1, shape.width >> mip);
      const height = Math.max(1, shape.height >> mip);
      const layout = levelLayout(shape.format, width, height);
      const data = reader.slice(offset, layout.byteLength, `face ${face} mip ${mip}`);
      levels.push({ face, mip, width, height, offset, data, ...layout });
      offset += layout.byteLength;
    }
  }
  return levels;
}

/** The levels of a 2D texture no larger than `size` a side, as a texture of its own. */
export function ddsUpTo(dds: DdsTexture, size: number): DdsTexture {
  if (dds.faceCount !== 1) throw new AssetError("DDS: a cube map where a 2D texture is needed");
  const first = dds.levels.findIndex((l) => Math.max(l.width, l.height) <= size);
  const levels = dds.levels.slice(first < 0 ? dds.levels.length - 1 : first);
  const top = levels[0] as TextureLevel;
  const dataBytes = levels.reduce((sum, level) => sum + level.byteLength, 0);
  return {
    ...dds,
    width: top.width,
    height: top.height,
    mipLevelCount: levels.length,
    levels,
    dataBytes,
  };
}

/**
 * A DDS file of the levels of `bytes` (a 2D texture's DDS file) no larger than
 * `size` a side: its headers with the new size, level count and top level's
 * size, then those levels' bytes as they are (nothing lost at those sizes).
 */
export function ddsBytesUpTo(bytes: Uint8Array, size: number): Uint8Array {
  const dds = readDds(bytes);
  const kept = ddsUpTo(dds, size);
  const headers = (dds.levels[0] as TextureLevel).offset;
  const out = new Uint8Array(headers + kept.dataBytes);
  out.set(bytes.subarray(0, headers));
  const view = new DataView(out.buffer);
  view.setUint32(8, view.getUint32(8, true) | FLAG_MIPMAPCOUNT, true);
  view.setUint32(12, kept.height, true);
  view.setUint32(16, kept.width, true);
  view.setUint32(20, (kept.levels[0] as TextureLevel).byteLength, true);
  view.setUint32(28, kept.mipLevelCount, true);
  let at = headers;
  for (const level of kept.levels) {
    out.set(level.data, at);
    at += level.byteLength;
  }
  return out;
}
