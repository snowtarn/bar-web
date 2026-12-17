// The encoders' own files: astcenc's .astc (a 16-byte header, then the blocks)
// and etcpak's PVR version 3 (a 52-byte header, metadata, then the blocks).

const ASTC_MAGIC = 0x5ca1ab13;
const PVR_VERSION = 0x03525650;

export interface AstcFile {
  blockX: number;
  blockY: number;
  width: number;
  height: number;
  blocks: Uint8Array;
}

const u24 = (b: Uint8Array, at: number) =>
  (b[at] as number) | ((b[at + 1] as number) << 8) | ((b[at + 2] as number) << 16);

export function readAstcFile(bytes: Uint8Array): AstcFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16 || view.getUint32(0, true) !== ASTC_MAGIC)
    throw new Error("not an .astc file");
  const [blockX, blockY] = [bytes[4] as number, bytes[5] as number];
  const [width, height] = [u24(bytes, 7), u24(bytes, 10)];
  const blocks = bytes.subarray(16);
  const expected = Math.ceil(width / blockX) * Math.ceil(height / blockY) * 16;
  if (blocks.length !== expected) throw new Error(`.astc: ${blocks.length} bytes, not ${expected}`);
  return { blockX, blockY, width, height, blocks };
}

export function writeAstcFile(file: AstcFile): Uint8Array {
  const out = new Uint8Array(16 + file.blocks.length);
  new DataView(out.buffer).setUint32(0, ASTC_MAGIC, true);
  const size = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff];
  out.set([file.blockX, file.blockY, 1, ...size(file.width), ...size(file.height), 1, 0, 0], 4);
  out.set(file.blocks, 16);
  return out;
}

/** The blocks of a PVR v3 file with one surface, face and level (as etcpak writes without -m). */
export function readPvrBlocks(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 52 || view.getUint32(0, true) !== PVR_VERSION)
    throw new Error("not a PVR v3 file");
  const mips = view.getUint32(44, true);
  if (mips !== 1) throw new Error(`PVR: ${mips} levels, 1 expected`);
  return bytes.subarray(52 + view.getUint32(48, true));
}
