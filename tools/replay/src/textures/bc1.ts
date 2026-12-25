// Textures as BC1 (DXT1), 4 bits a texel, for those whose alpha nobody reads: each block of 4 x 4
// texels has two end colours in 5, 6 and 5 bits, and each texel is one of them or of the two
// between. The ends start on the block's line of greatest spread, since a normal's channels often
// run against each other, and then move by single steps while the block comes nearer to its texels.
import { type RgbaImage, readDds } from "../../../../renderer/ts/assets/src/index.ts";

const TEXELS = 16;
const CHANNELS = [0, 1, 2] as const;
const TOP = [31, 63, 31] as const; // the greatest value of an end's channel
const ENDS = [0, 1, 2, 3, 4, 5] as const; // red, green and blue of both ends
const AXIS_ROUNDS = 6;
const STEP_ROUNDS = 8;

// The block at hand, written over for each: a large texture has a million of them.
const texels = new Float64Array(TEXELS * 3);
const colours = new Float64Array(4 * 3);
const ends = new Int32Array(6);

const top = (channel: number) => TOP[channel % 3] as number;

/** Reads the block at (x, y); past the image's edge its last texels again. */
function readBlock({ width, height, data }: RgbaImage, x: number, y: number): void {
  for (let i = 0; i < TEXELS; i++) {
    const column = Math.min(width - 1, x + (i & 3));
    const row = Math.min(height - 1, y + (i >> 2));
    for (const k of CHANNELS) texels[i * 3 + k] = data[(row * width + column) * 4 + k] as number;
  }
}

function meanColour(): number[] {
  return CHANNELS.map((k) => {
    let sum = 0;
    for (let i = 0; i < TEXELS; i++) sum += texels[i * 3 + k] as number;
    return sum / TEXELS;
  });
}

// How far texel `i` lies along `axis` from `mean`.
function along(i: number, mean: number[], axis: number[]): number {
  let sum = 0;
  for (const k of CHANNELS)
    sum += ((texels[i * 3 + k] as number) - (mean[k] as number)) * (axis[k] as number);
  return sum;
}

// The direction in which the texels differ most, by power iteration from the widest channel.
function spreadAxis(mean: number[]): number[] {
  const spread = CHANNELS.map((k) => {
    const unit = CHANNELS.map((j) => Number(j === k));
    let sum = 0;
    for (let i = 0; i < TEXELS; i++) sum += along(i, mean, unit) ** 2;
    return sum;
  });
  const widest = spread.indexOf(Math.max(...spread));
  let axis = CHANNELS.map((k) => Number(k === widest));
  for (let round = 0; round < AXIS_ROUNDS; round++) {
    const next = [0, 0, 0];
    for (let i = 0; i < TEXELS; i++) {
      const t = along(i, mean, axis);
      for (const k of CHANNELS)
        next[k] = (next[k] as number) + t * ((texels[i * 3 + k] as number) - (mean[k] as number));
    }
    const length = Math.hypot(...next) || 1;
    axis = next.map((v) => v / length);
  }
  return axis;
}

const nearestEnd = (value: number, channel: number) =>
  Math.max(0, Math.min(top(channel), Math.round((value * top(channel)) / 255)));

function putFirstEnds(): void {
  const mean = meanColour();
  const axis = spreadAxis(mean);
  let low = 0;
  let high = 0;
  for (let i = 0; i < TEXELS; i++) {
    const t = along(i, mean, axis);
    low = Math.min(low, t);
    high = Math.max(high, t);
  }
  for (const k of CHANNELS) {
    ends[k] = nearestEnd((mean[k] as number) + (axis[k] as number) * high, k);
    ends[3 + k] = nearestEnd((mean[k] as number) + (axis[k] as number) * low, k);
  }
}

// An end's channel as 8 bits, as a GPU widens it.
function widened(end: number): number {
  const value = ends[end] as number;
  return end % 3 === 1 ? (value << 2) | (value >> 4) : (value << 3) | (value >> 2);
}

function putColours(): void {
  for (const k of CHANNELS) {
    const first = widened(k);
    const second = widened(3 + k);
    colours[k] = first;
    colours[3 + k] = second;
    colours[6 + k] = (2 * first + second) / 3;
    colours[9 + k] = (first + 2 * second) / 3;
  }
}

function distance(texel: number, colour: number): number {
  let sum = 0;
  for (const k of CHANNELS)
    sum += ((texels[texel * 3 + k] as number) - (colours[colour * 3 + k] as number)) ** 2;
  return sum;
}

function nearestColour(texel: number): number {
  let best = 0;
  for (let c = 1; c < 4; c++) if (distance(texel, c) < distance(texel, best)) best = c;
  return best;
}

// The block's squared error with the ends as they are.
function blockError(): number {
  putColours();
  let sum = 0;
  for (let i = 0; i < TEXELS; i++)
    sum += Math.min(distance(i, 0), distance(i, 1), distance(i, 2), distance(i, 3));
  return sum;
}

// The error with one end's channel moved by `step`, which stays only if that is below `error`.
function tryStep(end: number, step: number, error: number): number {
  const before = ends[end] as number;
  if (before + step < 0 || before + step > top(end)) return error;
  ends[end] = before + step;
  const moved = blockError();
  if (moved < error) return moved;
  ends[end] = before;
  return error;
}

function improveEnds(): void {
  let error = blockError();
  for (let round = 0; round < STEP_ROUNDS && error > 0; round++) {
    const before = error;
    for (const end of ENDS) for (const step of [-1, 1]) error = tryStep(end, step, error);
    if (error === before) return;
  }
}

const packed = (at: number) =>
  ((ends[at] as number) << 11) | ((ends[at + 1] as number) << 5) | (ends[at + 2] as number);

// The larger end goes first: the other order would mean three colours and a transparent one.
function writeBlock(out: DataView, at: number): void {
  const [first, second] = [packed(0), packed(3)];
  const swapped = first < second ? 1 : 0; // colours 0 and 1, and 2 and 3, change places
  putColours();
  let choices = 0;
  if (first !== second)
    for (let i = TEXELS - 1; i >= 0; i--) choices = (choices << 2) | (nearestColour(i) ^ swapped);
  out.setUint16(at, Math.max(first, second), true);
  out.setUint16(at + 2, Math.min(first, second), true);
  out.setUint32(at + 4, choices >>> 0, true);
}

/** The image's blocks, row by row; its alpha is left out. */
export function encodeBc1(image: RgbaImage): Uint8Array {
  const across = Math.ceil(image.width / 4);
  const blocks = new Uint8Array(across * Math.ceil(image.height / 4) * 8);
  const out = new DataView(blocks.buffer);
  for (let block = 0; block * 8 < blocks.length; block++) {
    readBlock(image, (block % across) * 4, Math.floor(block / across) * 4);
    putFirstEnds();
    improveEnds();
    writeBlock(out, block * 8);
  }
  return blocks;
}

function rgbaOf(bgra: Uint8Array): Uint8Array {
  const rgba = Uint8Array.from(bgra);
  for (let i = 0; i < bgra.length; i += 4) {
    rgba[i] = bgra[i + 2] as number;
    rgba[i + 2] = bgra[i] as number;
  }
  return rgba;
}

const HEADER_BYTES = 128;

// The header of the texture's file, for BC1 levels of which the first has `topBytes`.
function bc1Header(file: Uint8Array, topBytes: number): Uint8Array {
  const header = file.slice(0, HEADER_BYTES);
  const view = new DataView(header.buffer);
  view.setUint32(8, (view.getUint32(8, true) & ~0x8) | 0x80000, true); // a size, not a pitch
  view.setUint32(20, topBytes, true);
  header.fill(0, 80, 108); // the pixel format's flags, code, bits and masks
  view.setUint32(80, 0x4, true); // a code
  header.set(new TextEncoder().encode("DXT1"), 84);
  return header;
}

/**
 * The DDS file with every level as BC1, without its alpha; null for one that is not stored as
 * plain BGRA, or whose size is not whole blocks, as GPUs want it.
 */
export function asBc1(file: Uint8Array): Uint8Array | null {
  const { format, width, height, faceCount, levels } = readDds(file);
  if (format !== "bgra8unorm" || faceCount !== 1 || width % 4 !== 0 || height % 4 !== 0)
    return null;
  const blocks = levels.map((l) => encodeBc1({ ...l, data: rgbaOf(l.data) }));
  return Buffer.concat([bc1Header(file, (blocks[0] as Uint8Array).length), ...blocks]);
}
