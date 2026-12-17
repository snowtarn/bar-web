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

type Rgba = [number, number, number, number];
type Palette = [Rgba, Rgba, Rgba, Rgba];

/** The two endpoint colours of a block (RGB565) as 8-bit RGB. */
function endpoint(value: number): [number, number, number] {
  const r = (value >> 11) & 31;
  const g = (value >> 5) & 63;
  const b = value & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

/**
 * The colour block's four colours. BC1 with c0 <= c1 has three colours and
 * transparent black; BC2 and BC3 always use four colours (`fourColours`).
 */
function palette(c0: number, c1: number, fourColours: boolean): Palette {
  const a = endpoint(c0);
  const b = endpoint(c1);
  const mix = (wa: number, wb: number, d: number): [number, number, number] => [
    Math.floor((wa * a[0] + wb * b[0]) / d),
    Math.floor((wa * a[1] + wb * b[1]) / d),
    Math.floor((wa * a[2] + wb * b[2]) / d),
  ];
  if (fourColours || c0 > c1)
    return [
      [...a, 255],
      [...b, 255],
      [...mix(2, 1, 3), 255],
      [...mix(1, 2, 3), 255],
    ];
  return [
    [...a, 255],
    [...b, 255],
    [...mix(1, 1, 2), 255],
    [0, 0, 0, 0],
  ];
}

/** The 16 alpha values of a BC2 block (4 bits each, explicit). */
function explicitAlpha(view: DataView, at: number): number[] {
  const out: number[] = [];
  for (let p = 0; p < 16; p++) {
    const nibble = (view.getUint8(at + (p >> 1)) >> ((p & 1) * 4)) & 15;
    out.push(nibble * 17);
  }
  return out;
}

/** The 16 alpha values of a BC3 block (two endpoints, 3-bit indices). */
function interpolatedAlpha(view: DataView, at: number): number[] {
  const a0 = view.getUint8(at);
  const a1 = view.getUint8(at + 1);
  const values = [a0, a1];
  if (a0 > a1) {
    for (let i = 1; i <= 6; i++) values.push(Math.floor(((7 - i) * a0 + i * a1) / 7));
  } else {
    for (let i = 1; i <= 4; i++) values.push(Math.floor(((5 - i) * a0 + i * a1) / 5));
    values.push(0, 255);
  }
  // 48 bits of indices, little-endian, after the endpoints.
  const low = view.getUint32(at + 2, true);
  const high = view.getUint16(at + 6, true);
  const out: number[] = [];
  for (let p = 0; p < 16; p++) {
    const bit = 3 * p;
    const index =
      bit + 3 <= 32
        ? (low >>> bit) & 7
        : bit >= 32
          ? (high >>> (bit - 32)) & 7
          : ((low >>> bit) | (high << (32 - bit))) & 7;
    out.push(values[index] as number);
  }
  return out;
}

interface Scheme {
  blockBytes: number;
  /** Offset of the colour block inside a block. */
  colourAt: number;
  fourColours: boolean;
  /** The block's 16 alpha values, or null to keep the colour block's alpha. */
  alpha: ((view: DataView, at: number) => number[]) | null;
}

const BC1: Scheme = { blockBytes: 8, colourAt: 0, fourColours: false, alpha: null };
const BC2: Scheme = { blockBytes: 16, colourAt: 8, fourColours: true, alpha: explicitAlpha };
const BC3: Scheme = { blockBytes: 16, colourAt: 8, fourColours: true, alpha: interpolatedAlpha };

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
      writeBlock(view, at, scheme, out, { x: bx * 4, y: by * 4, width, height });
    }
  }
  return { width, height, bytesPerRow: width * 4, rowsPerImage: height, data: out };
}

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

function writeBlock(view: DataView, at: number, scheme: Scheme, out: Uint8Array, place: Place) {
  const c = at + scheme.colourAt;
  const colours = palette(view.getUint16(c, true), view.getUint16(c + 2, true), scheme.fourColours);
  const indices = view.getUint32(c + 4, true);
  const alpha = scheme.alpha?.(view, at) ?? null;
  for (let p = 0; p < 16; p++) {
    const x = place.x + (p % 4);
    const y = place.y + Math.floor(p / 4);
    if (x >= place.width || y >= place.height) continue;
    const to = (y * place.width + x) * 4;
    out.set(colours[((indices >>> (2 * p)) & 3) as 0 | 1 | 2 | 3], to);
    if (alpha) out[to + 3] = alpha[p] as number;
  }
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
