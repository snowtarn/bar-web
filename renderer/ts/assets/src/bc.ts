import { AssetError } from "./errors.ts";

/** An RGBA8 image decoded from a block-compressed level, laid out for `writeTexture`. */
export interface DecodedLevel {
  width: number;
  height: number;
  bytesPerRow: number;
  rowsPerImage: number;
  data: Uint8Array;
}

/** A block-compressed level as the readers give it (see `TextureLevel`). */
interface BcLevel {
  width: number;
  height: number;
  data: Uint8Array;
}

// The block at hand: its four colours (RGBA) and its 16 alpha values. Written over for each
// block, since a large texture has 65,536 of them and is decoded in one go.
const colours = new Uint8Array(16);
const alphas = new Uint8Array(16);
const steps = new Uint8Array(8); // the alpha values a BC3 block chooses from

/** Writes an endpoint colour (RGB565) as colour `i`, opaque. */
function putEndpoint(i: number, value: number): void {
  const r = (value >> 11) & 31;
  const g = (value >> 5) & 63;
  const b = value & 31;
  colours[i * 4] = (r << 3) | (r >> 2);
  colours[i * 4 + 1] = (g << 2) | (g >> 4);
  colours[i * 4 + 2] = (b << 3) | (b >> 2);
  colours[i * 4 + 3] = 255;
}

/** Writes colour `i` as `wa` parts of the first endpoint and `wb` of the second, opaque. */
function putMix(i: number, wa: number, wb: number): void {
  for (let k = 0; k < 3; k++)
    colours[i * 4 + k] = Math.floor(
      (wa * (colours[k] as number) + wb * (colours[4 + k] as number)) / (wa + wb),
    );
  colours[i * 4 + 3] = 255;
}

/**
 * The colour block's four colours. BC1 with c0 <= c1 has three colours and
 * transparent black; BC2 and BC3 always use four colours (`fourColours`).
 */
function putPalette(c0: number, c1: number, fourColours: boolean): void {
  putEndpoint(0, c0);
  putEndpoint(1, c1);
  if (fourColours || c0 > c1) {
    putMix(2, 2, 1);
    putMix(3, 1, 2);
  } else {
    putMix(2, 1, 1);
    colours.fill(0, 12);
  }
}

/** The 16 alpha values of a BC2 block (4 bits each, explicit). */
function putExplicitAlpha(view: DataView, at: number): void {
  for (let p = 0; p < 16; p++)
    alphas[p] = ((view.getUint8(at + (p >> 1)) >> ((p & 1) * 4)) & 15) * 17;
}

/** The 16 alpha values of a BC3 block (two endpoints, 3-bit indices). */
function putInterpolatedAlpha(view: DataView, at: number): void {
  const a0 = view.getUint8(at);
  const a1 = view.getUint8(at + 1);
  const parts = a0 > a1 ? 7 : 5;
  steps[0] = a0;
  steps[1] = a1;
  for (let i = 1; i < parts; i++) steps[i + 1] = Math.floor(((parts - i) * a0 + i * a1) / parts);
  if (parts === 5) {
    steps[6] = 0;
    steps[7] = 255;
  }
  // 48 bits of indices, little-endian, after the endpoints: 24 for each two rows
  const first = view.getUint32(at + 2, true);
  const second = view.getUint32(at + 4, true) >>> 8;
  for (let p = 0; p < 8; p++) {
    alphas[p] = steps[(first >>> (3 * p)) & 7] as number;
    alphas[8 + p] = steps[(second >>> (3 * p)) & 7] as number;
  }
}

interface Scheme {
  blockBytes: number;
  /** Offset of the colour block inside a block. */
  colourAt: number;
  fourColours: boolean;
  /** Writes the block's 16 alpha values, or null to keep the colour block's alpha. */
  alpha: ((view: DataView, at: number) => void) | null;
}

const BC1: Scheme = { blockBytes: 8, colourAt: 0, fourColours: false, alpha: null };
const BC2: Scheme = { blockBytes: 16, colourAt: 8, fourColours: true, alpha: putExplicitAlpha };
const BC3: Scheme = { blockBytes: 16, colourAt: 8, fourColours: true, alpha: putInterpolatedAlpha };

function decode(level: BcLevel, scheme: Scheme): DecodedLevel {
  const { width, height } = level;
  const blocksX = Math.ceil(width / 4);
  const blocksY = Math.ceil(height / 4);
  const needed = blocksX * blocksY * scheme.blockBytes;
  if (level.data.byteLength < needed)
    throw new AssetError(`block-compressed level ${width}x${height} needs ${needed} bytes`);
  const out = new Uint8Array(width * height * 4);
  const view = new DataView(level.data.buffer, level.data.byteOffset, level.data.byteLength);
  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      const at = (by * blocksX + bx) * scheme.blockBytes;
      readBlock(view, at, scheme);
      writeBlock(view.getUint32(at + scheme.colourAt + 4, true), out, bx * 4, by * 4, level);
      if (scheme.alpha) writeAlpha(out, bx * 4, by * 4, level);
    }
  }
  return { width, height, bytesPerRow: width * 4, rowsPerImage: height, data: out };
}

function readBlock(view: DataView, at: number, scheme: Scheme): void {
  const c = at + scheme.colourAt;
  putPalette(view.getUint16(c, true), view.getUint16(c + 2, true), scheme.fourColours);
  scheme.alpha?.(view, at);
}

// The block's pixels by their colour `indices`, at (x, y); those outside the level are left out.
function writeBlock(indices: number, out: Uint8Array, x: number, y: number, level: BcLevel): void {
  const across = Math.min(4, level.width - x);
  const down = Math.min(4, level.height - y);
  for (let row = 0; row < down; row++) {
    let to = ((y + row) * level.width + x) * 4;
    for (let p = row * 4; p < row * 4 + across; p++) {
      const from = ((indices >>> (2 * p)) & 3) * 4;
      for (let k = 0; k < 4; k++) out[to++] = colours[from + k] as number;
    }
  }
}

// The block's alpha values over its pixels' own.
function writeAlpha(out: Uint8Array, x: number, y: number, level: BcLevel): void {
  const across = Math.min(4, level.width - x);
  const down = Math.min(4, level.height - y);
  for (let row = 0; row < down; row++)
    for (let p = 0; p < across; p++)
      out[((y + row) * level.width + x + p) * 4 + 3] = alphas[row * 4 + p] as number;
}

/**
 * Decodes one BC1 level into RGBA8, for GPUs without `texture-compression-bc`.
 * Levels smaller than a block decode to their own size.
 */
export function decodeBc1(level: BcLevel): DecodedLevel {
  return decode(level, BC1);
}

/** Decodes one BC2 (DXT3) level into RGBA8. */
export function decodeBc2(level: BcLevel): DecodedLevel {
  return decode(level, BC2);
}

/** Decodes one BC3 (DXT5) level into RGBA8. */
export function decodeBc3(level: BcLevel): DecodedLevel {
  return decode(level, BC3);
}

const DECODERS: Record<string, (level: BcLevel) => DecodedLevel> = {
  "bc1-rgba-unorm": decodeBc1,
  "bc2-rgba-unorm": decodeBc2,
  "bc3-rgba-unorm": decodeBc3,
};

/** The RGBA8 decoder for a format, or null when there is none. */
export function bcDecoder(format: string): ((level: BcLevel) => DecodedLevel) | null {
  return DECODERS[format] ?? null;
}
