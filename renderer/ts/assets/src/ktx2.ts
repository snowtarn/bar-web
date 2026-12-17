// KTX2 files of the phone texture set (tools/replay/src/textures): one
// texture in ASTC or ETC2, 2D or a 2D array (the ground's tile pages), with its
// mip levels; no supercompression (the store gzips the file). The Khronos KTX 2.0
// specification's layout; only the fields these files use are read.
import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";
import { FORMAT_INFO, levelLayout, type TextureFormat, type TextureLevel } from "./texture.ts";

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
const HEADER_BYTES = 80; // identifier, header and index
const LEVEL_INDEX_BYTES = 24;

/** The Vulkan format numbers of the formats the phone set writes. */
const VK_FORMATS: Partial<Record<TextureFormat, number>> = {
  "etc2-rgb8unorm": 147,
  "etc2-rgba8unorm": 151,
  "astc-4x4-unorm": 157,
  "astc-8x8-unorm": 171,
};

// The data format descriptor's colour model and channels per format.
const DFD: Partial<Record<TextureFormat, { model: number; channels: number[] }>> = {
  "etc2-rgb8unorm": { model: 161, channels: [2] }, // KHR_DF_MODEL_ETC2: colour
  "etc2-rgba8unorm": { model: 161, channels: [15, 2] }, // alpha block, then colour
  "astc-4x4-unorm": { model: 162, channels: [0] }, // KHR_DF_MODEL_ASTC
  "astc-8x8-unorm": { model: 162, channels: [0] },
};

interface Ktx2Texture {
  format: TextureFormat;
  width: number;
  height: number;
  /** Array layers (1 for a plain 2D texture). */
  layers: number;
  /** Level 0 first; an array texture's level holds every layer, one after the other. */
  levels: TextureLevel[];
}

/** True when `bytes` start like a KTX2 file. */
export function isKtx2(bytes: Uint8Array): boolean {
  return bytes.length >= IDENTIFIER.length && IDENTIFIER.every((b, i) => bytes[i] === b);
}

function formatOf(vkFormat: number): TextureFormat {
  const entry = Object.entries(VK_FORMATS).find(([, vk]) => vk === vkFormat);
  if (!entry) throw new AssetError(`KTX2: Vulkan format ${vkFormat} is not one of the phone set's`);
  return entry[0] as TextureFormat;
}

// A 64-bit offset or length: the high word must be 0 (files here are far below 4 GiB).
function u64(r: ByteReader, offset: number, field: string): number {
  if (r.u32(offset + 4, field) !== 0) throw new AssetError(`KTX2: ${field} is too large`);
  return r.u32(offset, field);
}

function readLevel(r: ByteReader, format: TextureFormat, header: Header, mip: number) {
  const at = HEADER_BYTES + mip * LEVEL_INDEX_BYTES;
  const offset = u64(r, at, "level offset");
  const byteLength = u64(r, at + 8, "level length");
  const width = Math.max(1, header.width >> mip);
  const height = Math.max(1, header.height >> mip);
  const layout = levelLayout(format, width, height);
  const expected = layout.byteLength * header.layers;
  if (byteLength !== expected)
    throw new AssetError(`KTX2: level ${mip} has ${byteLength} bytes, not ${expected}`);
  const data = r.slice(offset, byteLength, `level ${mip}`);
  const { bytesPerRow, rowsPerImage } = layout;
  return { face: 0, mip, width, height, offset, byteLength, bytesPerRow, rowsPerImage, data };
}

interface Header {
  vkFormat: number;
  width: number;
  height: number;
  layers: number;
  levelCount: number;
}

function readHeader(r: ByteReader): Header {
  const word = (i: number) => r.u32(IDENTIFIER.length + i * 4, "header");
  if (word(4) !== 0 || word(6) !== 1) throw new AssetError("KTX2: only 2D textures are read");
  if (word(8) !== 0) throw new AssetError("KTX2: supercompressed files are not read");
  const levelCount = word(7);
  if (levelCount < 1 || levelCount > 16) throw new AssetError(`KTX2: ${levelCount} levels`);
  const header = { vkFormat: word(0), width: word(2), height: word(3), levelCount };
  return { ...header, layers: Math.max(1, word(5)) };
}

export function readKtx2(bytes: Uint8Array): Ktx2Texture {
  if (!isKtx2(bytes)) throw new AssetError("KTX2: not a KTX2 file");
  const r = new ByteReader(bytes, "KTX2");
  const header = readHeader(r);
  const format = formatOf(header.vkFormat);
  const levels = Array.from({ length: header.levelCount }, (_, mip) =>
    readLevel(r, format, header, mip),
  );
  return { format, width: header.width, height: header.height, layers: header.layers, levels };
}

/** The data format descriptor (one basic block) of a phone format. */
function descriptor(format: TextureFormat): Uint8Array {
  const dfd = DFD[format];
  if (!dfd) throw new AssetError(`KTX2: no descriptor for ${format}`);
  const { blockSize, blockBytes } = FORMAT_INFO[format];
  const blockBytesTotal = 24 + 16 * dfd.channels.length;
  const out = new Uint8Array(4 + blockBytesTotal);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.length, true);
  view.setUint16(8, 2, true); // version
  view.setUint16(10, blockBytesTotal, true);
  out.set([dfd.model, 1, 1, 0, blockSize - 1, blockSize - 1, 0, 0, blockBytes], 12);
  const sampleBits = (blockBytes * 8) / dfd.channels.length;
  dfd.channels.forEach((channel, i) => {
    const at = 28 + i * 16;
    view.setUint16(at, i * sampleBits, true);
    out[at + 2] = sampleBits - 1;
    out[at + 3] = channel;
    view.setUint32(at + 12, 0xffffffff, true);
  });
  return out;
}

/** A KTX2 file of `levels` (level 0 first; each holding every layer) in `format`. */
export function writeKtx2(
  format: TextureFormat,
  width: number,
  height: number,
  layers: number,
  levels: Uint8Array[],
): Uint8Array {
  const vkFormat = VK_FORMATS[format];
  if (vkFormat === undefined) throw new AssetError(`KTX2: no Vulkan format for ${format}`);
  const dfd = descriptor(format);
  const dfdOffset = HEADER_BYTES + levels.length * LEVEL_INDEX_BYTES;
  const align = FORMAT_INFO[format].blockBytes; // lcm(block bytes, 4)
  const offsets: number[] = [];
  let end = dfdOffset + dfd.length;
  for (let mip = levels.length - 1; mip >= 0; mip--) {
    end = Math.ceil(end / align) * align; // smallest level first, as the specification has it
    offsets[mip] = end;
    end += (levels[mip] as Uint8Array).length;
  }
  const out = new Uint8Array(end);
  const view = new DataView(out.buffer);
  out.set(IDENTIFIER);
  const header = [vkFormat, 1, width, height, 0, layers > 1 ? layers : 0, 1, levels.length, 0];
  header.forEach((v, i) => {
    view.setUint32(12 + i * 4, v, true);
  });
  view.setUint32(48, dfdOffset, true);
  view.setUint32(52, dfd.length, true);
  levels.forEach((data, mip) => {
    const at = HEADER_BYTES + mip * LEVEL_INDEX_BYTES;
    view.setBigUint64(at, BigInt(offsets[mip] as number), true);
    view.setBigUint64(at + 8, BigInt(data.length), true);
    view.setBigUint64(at + 16, BigInt(data.length), true);
    out.set(data, offsets[mip]);
  });
  out.set(dfd, dfdOffset);
  return out;
}
