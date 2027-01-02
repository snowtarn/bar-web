import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";
import type { RgbaImage } from "./rgba.ts";

const HEADER_SIZE = 18;
const MAX_SIZE = 16384;

// Image types: colour-mapped ones (1, 9) are not used by BAR's textures.
const TRUE_COLOUR = 2;
const GREY = 3;
const RLE_TRUE_COLOUR = 10;
const RLE_GREY = 11;

const TOP_TO_BOTTOM = 0x20;
const RIGHT_TO_LEFT = 0x10;

interface TgaHeader {
  type: number;
  width: number;
  height: number;
  bytesPerPixel: number;
  descriptor: number;
  dataAt: number;
}

/** Which row of the image comes first in the pixels read. */
type RowOrder = "top-first" | "bottom-first";

/**
 * Parse a TGA file (true colour or grey, 8, 24 or 32 bits, raw or run-length
 * encoded) into RGBA8 with the image's top row first (or, for a GPU upload that
 * wants the bottom row first, as a DDS file's rows are, `rows` says so), whatever
 * the file's origin. One array is made: the pixels are written where they end up
 * and turned in place.
 */
export function readTga(bytes: Uint8Array, rows: RowOrder = "top-first"): RgbaImage {
  const reader = new ByteReader(bytes, "TGA");
  const header = readHeader(reader);
  const pixels = header.width * header.height;
  reader.check(header.dataAt, leastBytes(header, pixels), "pixels"); // before the image is made room for
  const words = new Uint32Array(pixels); // a pixel a word: r, g, b, a from the lowest byte
  if (header.type === RLE_TRUE_COLOUR || header.type === RLE_GREY) unpackRle(reader, header, words);
  else unpackRaw(reader, header, words);
  turn(header, words, rows === "bottom-first");
  return { width: header.width, height: header.height, data: new Uint8Array(words.buffer) };
}

/** What the pixels take in the file at least: run-length packets hold 128 pixels at most. */
function leastBytes({ type, bytesPerPixel }: TgaHeader, pixels: number): number {
  const packed = type === RLE_TRUE_COLOUR || type === RLE_GREY;
  return packed ? Math.ceil(pixels / 128) * (1 + bytesPerPixel) : pixels * bytesPerPixel;
}

function readHeader(reader: ByteReader): TgaHeader {
  reader.check(0, HEADER_SIZE, "header");
  const type = reader.u8(2, "image type");
  if (![TRUE_COLOUR, GREY, RLE_TRUE_COLOUR, RLE_GREY].includes(type))
    throw new AssetError(`TGA: unsupported image type ${type}`);
  const width = reader.u16(12, "width");
  const height = reader.u16(14, "height");
  if (width < 1 || height < 1 || width > MAX_SIZE || height > MAX_SIZE)
    throw new AssetError(`TGA: unsupported size ${width}x${height}`);
  const bits = reader.u8(16, "bits per pixel");
  const grey = type === GREY || type === RLE_GREY;
  if (grey ? bits !== 8 : bits !== 24 && bits !== 32)
    throw new AssetError(`TGA: unsupported ${bits} bits per pixel for image type ${type}`);
  const colourMapBytes = reader.u8(1, "colour map type")
    ? reader.u16(5, "colour map length") * Math.ceil(reader.u8(7, "colour map entry size") / 8)
    : 0;
  return {
    type,
    width,
    height,
    bytesPerPixel: bits / 8,
    descriptor: reader.u8(17, "descriptor"),
    dataAt: HEADER_SIZE + reader.u8(0, "id length") + colourMapBytes,
  };
}

/** The pixel of `size` bytes (BGR, BGRA or grey) at `at` as a word, r in its lowest byte. */
function pixelWord(bytes: Uint8Array, at: number, size: number): number {
  if (size === 1) {
    const grey = bytes[at] as number;
    return (grey | (grey << 8) | (grey << 16) | (255 << 24)) >>> 0;
  }
  const alpha = size === 4 ? (bytes[at + 3] as number) : 255;
  const b = bytes[at] as number;
  const g = bytes[at + 1] as number;
  const r = bytes[at + 2] as number;
  return (r | (g << 8) | (b << 16) | (alpha << 24)) >>> 0;
}

/** Uncompressed pixels, in the file's order. */
function unpackRaw(reader: ByteReader, header: TgaHeader, words: Uint32Array): void {
  const size = header.bytesPerPixel;
  const source = reader.slice(header.dataAt, words.length * size, "pixels");
  for (let p = 0; p < words.length; p++) words[p] = pixelWord(source, p * size, size);
}

/** Run-length packets: a count byte (top bit: repeat), then one or `count` pixels. */
function unpackRle(reader: ByteReader, header: TgaHeader, words: Uint32Array): void {
  const size = header.bytesPerPixel;
  let at = header.dataAt;
  for (let done = 0; done < words.length; ) {
    const packet = reader.u8(at++, "packet");
    const count = (packet & 0x7f) + 1;
    if (done + count > words.length)
      throw new AssetError("TGA: run-length data runs past the image");
    const repeat = (packet & 0x80) !== 0;
    const source = reader.slice(at, (repeat ? 1 : count) * size, "packet pixels");
    for (let i = 0; i < count; i++)
      words[done + i] = pixelWord(source, repeat ? 0 : i * size, size);
    at += source.length;
    done += count;
  }
}

/** In place: the rows' order the caller wants (the file's origin bits say how they are stored), left to right. */
function turn(header: TgaHeader, words: Uint32Array, bottomFirst: boolean): void {
  const { width, height, descriptor } = header;
  const storedBottomFirst = (descriptor & TOP_TO_BOTTOM) === 0; // bottom-left origin, the default
  if (storedBottomFirst !== bottomFirst) swapRows(words, width, height);
  if ((descriptor & RIGHT_TO_LEFT) !== 0) mirrorRows(words, width, height);
}

function swapRows(words: Uint32Array, width: number, height: number): void {
  for (let y = 0; y < height >> 1; y++) {
    const top = y * width;
    const bottom = (height - 1 - y) * width;
    for (let x = 0; x < width; x++) {
      const kept = words[top + x] as number;
      words[top + x] = words[bottom + x] as number;
      words[bottom + x] = kept;
    }
  }
}

function mirrorRows(words: Uint32Array, width: number, height: number): void {
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width >> 1; x++) {
      const kept = words[row + x] as number;
      words[row + x] = words[row + width - 1 - x] as number;
      words[row + width - 1 - x] = kept;
    }
  }
}
