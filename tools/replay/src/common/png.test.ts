import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync, inflateSync } from "node:zlib";
import { decodePng, encodePng, type Image, scanlines } from "./png.ts";

// The chunks of a PNG file in order: type and data.
function chunks(png: Buffer): { type: string; data: Buffer }[] {
  const out = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    out.push({
      type: png.toString("latin1", at + 4, at + 8),
      data: png.subarray(at + 8, at + 8 + length),
    });
    at += 12 + length;
  }
  return out;
}

const pixels = (width: number, height: number, channels = 4): Image => ({
  width,
  height,
  data: Uint8Array.from({ length: width * height * channels }, (_, i) => (i * 37) & 0xff),
});

// A chunk without its CRC (decodePng does not check CRCs).
function part(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  out.set(data, 8);
  return out;
}

// A PNG of the given size, colour type and depth (8 bits default) from raw (filtered) rows, by hand.
function handMade(
  width: number,
  height: number,
  colourType: number,
  raw: Uint8Array,
  depth = 8,
): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, colourType], 8);
  const signature = encodePng(pixels(1, 1)).subarray(0, 8);
  return Buffer.concat([
    signature,
    part("IHDR", header),
    part("IDAT", deflateSync(raw)),
    part("IEND", new Uint8Array(0)),
  ]);
}

test("a PNG has its signature and the chunks IHDR, IDAT and IEND in order", () => {
  const png = encodePng(pixels(2, 1));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(
    chunks(png).map((c) => c.type),
    ["IHDR", "IDAT", "IEND"],
  );
});

test("IHDR has the size, 8 bits and the colour type of the channels", () => {
  const ihdr = (channels: 3 | 4) =>
    chunks(encodePng(pixels(2, 1, channels), { channels }))[0]?.data;
  assert.deepEqual(
    [ihdr(4)?.readUInt32BE(0), ihdr(4)?.readUInt32BE(4), ihdr(4)?.[8], ihdr(4)?.[9]],
    [2, 1, 8, 6],
  );
  assert.equal(ihdr(3)?.[9], 2);
});

test("IDAT inflates to the rows, each with filter type 0", () => {
  const image = pixels(1, 2);
  const idat = chunks(encodePng(image))[1]?.data as Buffer;
  assert.deepEqual(
    [...inflateSync(idat)],
    [0, ...image.data.subarray(0, 4), 0, ...image.data.subarray(4)],
  );
  assert.deepEqual(inflateSync(idat), scanlines(image));
});

test("the chunks' CRC is PNG's (IEND's is AE426082)", () => {
  assert.equal(
    encodePng(pixels(1, 1)).readUInt32BE(encodePng(pixels(1, 1)).length - 4),
    0xae426082,
  );
});

test("the same pixels and level give the same bytes; another level other bytes", () => {
  const image = pixels(64, 64);
  assert.deepEqual(encodePng(image, { level: 9 }), encodePng(image, { level: 9 }));
  assert.notDeepEqual(encodePng(image, { level: 0 }), encodePng(image, { level: 9 }));
});

test("pixels that do not fit the size are refused", () => {
  assert.throws(() => encodePng({ width: 2, height: 2, data: new Uint8Array(4) }), /do not fit/);
  assert.throws(() => encodePng(pixels(2, 2), { channels: 3 }), /do not fit/);
});

test("an RGBA image reads back as written", () => {
  const image = pixels(5, 3);
  assert.deepEqual(decodePng(encodePng(image)), image);
});

test("an RGB image reads back as RGBA, opaque", () => {
  const { data } = decodePng(
    encodePng({ width: 1, height: 1, data: Uint8Array.of(1, 2, 3) }, { channels: 3 }),
  );
  assert.deepEqual([...data], [1, 2, 3, 255]);
});

test("grey rows with the Sub and Up filters come out as RGBA", () => {
  const raw = Uint8Array.of(1, 10, 5, 2, 1, 2); // row 0: Sub, row 1: Up
  const { data } = decodePng(handMade(2, 2, 0, raw));
  assert.deepEqual([...data], [10, 10, 10, 255, 15, 15, 15, 255, 11, 11, 11, 255, 17, 17, 17, 255]);
});

// Undoes PNG's filters the plain way (the specification's formulas, byte by byte).
function referenceUnfilter(raw: Uint8Array, rowBytes: number, height: number, bpp: number) {
  const out = new Uint8Array(rowBytes * height);
  const at = (x: number, y: number) => (x < 0 || y < 0 ? 0 : (out[y * rowBytes + x] as number));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < rowBytes; x++) {
      const [a, b, c] = [at(x - bpp, y), at(x, y - 1), at(x - bpp, y - 1)];
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const filter = raw[y * (rowBytes + 1)] as number;
      const predictor = [0, a, b, (a + b) >> 1, paeth][filter] as number;
      out[y * rowBytes + x] = ((raw[y * (rowBytes + 1) + 1 + x] as number) + predictor) & 0xff;
    }
  return out;
}

test("RGB rows with every filter, the first row too, read as the specification says", () => {
  const [width, height, rowBytes] = [3, 6, 9];
  const raw = Uint8Array.from({ length: (rowBytes + 1) * height }, (_, i) =>
    i % (rowBytes + 1) === 0 ? ([4, 3, 0, 1, 2, 4][i / (rowBytes + 1)] as number) : (i * 53) & 0xff,
  );
  const expected = referenceUnfilter(raw, rowBytes, height, 3);
  const { data } = decodePng(handMade(width, height, 2, raw));
  const rgb = data.filter((_, i) => i % 4 !== 3);
  assert.deepEqual([...rgb], [...expected]);
});

test("a 16-bit RGBA image reads as 8-bit RGBA by rounding", () => {
  const raw = Uint8Array.of(0, 0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xff, 0xff);
  const { data } = decodePng(handMade(1, 1, 6, raw, 16));
  assert.deepEqual([...data], [0x12, 0x56, 0x9a, 0xff]);
});

test("16-bit rows are filtered by whole pixels, not samples", () => {
  const raw = Uint8Array.of(1, 0x10, 0x00, 0x01, 0x00); // Sub: the second grey sample adds the first's
  const { data } = decodePng(handMade(2, 1, 0, raw, 16));
  assert.deepEqual([...data], [0x10, 0x10, 0x10, 255, 0x11, 0x11, 0x11, 255]);
});

test("a depth other than 8 and 16 is refused", () => {
  assert.throws(() => decodePng(handMade(1, 1, 0, Uint8Array.of(0, 0), 4)), /depth 4/);
});
