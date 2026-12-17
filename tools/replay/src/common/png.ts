// PNG files written and read by the tools: not interlaced. Written 8-bit
// without row filters, as RGB or RGBA, at a chosen deflate level (the same
// pixels and level give the same bytes); read, 8 or 16 bits a sample, as grey,
// grey with alpha, RGB or RGBA, and returned as 8-bit RGBA (a 16-bit sample
// rounded to 8 bits).
import { constants, crc32, deflateSync, inflateSync } from "node:zlib";

export interface Image {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface PngOptions {
  /** 3 (RGB) or 4 (RGBA, the default): bytes per pixel in `data`. */
  channels?: 3 | 4;
  /** The deflate level, 0 to 9 (zlib's default if left out). */
  level?: number;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const COLOUR_TYPE = { 3: 2, 4: 6 } as const; // channels -> PNG colour type
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 }; // colour type -> channels

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function header(width: number, height: number, channels: 3 | 4): Buffer {
  const out = Buffer.alloc(13);
  out.writeUInt32BE(width, 0);
  out.writeUInt32BE(height, 4);
  out.set([8, COLOUR_TYPE[channels], 0, 0, 0], 8); // depth, colour, deflate, filter method, no interlace
  return out;
}

/** Each row prefixed with filter type 0 (none). */
export function scanlines(image: Image, channels: 3 | 4 = 4): Buffer {
  const { width, height, data } = image;
  const row = width * channels;
  if (data.length !== row * height)
    throw new Error(`PNG: ${data.length} bytes do not fit ${width} x ${height} x ${channels}`);
  const out = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++)
    out.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return out;
}

/** `image.data` holds width * height pixels of `channels` bytes, rows top first. */
export function encodePng(image: Image, options: PngOptions = {}): Buffer {
  const { channels = 4, level = constants.Z_DEFAULT_COMPRESSION } = options;
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header(image.width, image.height, channels)),
    chunk("IDAT", deflateSync(scanlines(image, channels), { level })),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// One row's filter undone: `line` (filtered) into `out` at `at`, the row above at `at - rowBytes`.
function unfilterRow(
  filter: number,
  line: Uint8Array,
  out: Uint8Array,
  at: number,
  rowBytes: number,
  bpp: number,
  first: boolean,
): void {
  const up = at - rowBytes;
  if (filter === 0 || (filter === 2 && first)) {
    out.set(line, at);
  } else if (filter === 1) {
    for (let x = 0; x < rowBytes; x++)
      out[at + x] = ((line[x] as number) + (x >= bpp ? (out[at + x - bpp] as number) : 0)) & 0xff;
  } else if (filter === 2) {
    for (let x = 0; x < rowBytes; x++)
      out[at + x] = ((line[x] as number) + (out[up + x] as number)) & 0xff;
  } else if (filter === 3) {
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? (out[at + x - bpp] as number) : 0;
      const b = first ? 0 : (out[up + x] as number);
      out[at + x] = ((line[x] as number) + ((a + b) >> 1)) & 0xff;
    }
  } else if (filter === 4) {
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? (out[at + x - bpp] as number) : 0;
      const b = first ? 0 : (out[up + x] as number);
      const c = x >= bpp && !first ? (out[up + x - bpp] as number) : 0;
      out[at + x] = ((line[x] as number) + paeth(a, b, c)) & 0xff;
    }
  } else throw new Error(`PNG: filter ${filter}`);
}

// Undoes the row filters; `bpp` bytes per pixel.
function unfilter(raw: Uint8Array, rowBytes: number, height: number, bpp: number): Uint8Array {
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const start = y * (rowBytes + 1);
    const line = raw.subarray(start + 1, start + 1 + rowBytes);
    unfilterRow(raw[start] as number, line, out, y * rowBytes, rowBytes, bpp, y === 0);
  }
  return out;
}

function toRgba(pixels: Uint8Array, channels: number): Uint8Array {
  if (channels === 4) return pixels;
  const n = pixels.length / channels;
  const out = new Uint8Array(n * 4);
  for (let i = 0, from = 0; i < n; i++, from += channels) {
    const grey = channels < 3;
    out[i * 4] = pixels[from] as number;
    out[i * 4 + 1] = pixels[grey ? from : from + 1] as number;
    out[i * 4 + 2] = pixels[grey ? from : from + 2] as number;
    out[i * 4 + 3] = channels === 2 ? (pixels[from + 1] as number) : 255;
  }
  return out;
}

// 16-bit (big-endian) samples as 8-bit ones, rounded as browsers do.
function toEightBit(pixels: Uint8Array): Uint8Array {
  const out = new Uint8Array(pixels.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = Math.round((((pixels[i * 2] as number) << 8) | (pixels[i * 2 + 1] as number)) / 257);
  return out;
}

/** An 8 or 16-bit PNG (grey, grey and alpha, RGB, RGBA; not interlaced) as 8-bit RGBA. */
export function decodePng(bytes: Uint8Array): Image {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("PNG: no signature");
  let [width, height, channels, depth] = [0, 0, 0, 0];
  const idat: Buffer[] = [];
  for (let at = 8; at + 8 <= buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString("latin1", at + 4, at + 8);
    const data = buffer.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      [width, height] = [data.readUInt32BE(0), data.readUInt32BE(4)];
      const [bits, colourType, , , interlace] = data.subarray(8, 13);
      depth = bits as number;
      channels = CHANNELS[colourType as number] ?? 0;
      if ((depth !== 8 && depth !== 16) || channels === 0 || interlace !== 0)
        throw new Error(`PNG: depth ${depth}, colour type ${colourType}, interlace ${interlace}`);
    }
    if (type === "IDAT") idat.push(data);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = channels * (depth / 8);
  const pixels = unfilter(raw, width * bpp, height, bpp);
  return { width, height, data: toRgba(depth === 16 ? toEightBit(pixels) : pixels, channels) };
}
