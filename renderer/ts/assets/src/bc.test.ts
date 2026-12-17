import assert from "node:assert/strict";
import { test } from "node:test";
import { bcDecoder, decodeBc1, decodeBc2, decodeBc3 } from "./bc.ts";
import { AssetError } from "./errors.ts";

// One BC1 block: endpoints (RGB565) and 16 two-bit indices, little-endian.
function block(c0: number, c1: number, indices: number): Uint8Array {
  const bytes = new Uint8Array(8);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, c0, true);
  view.setUint16(2, c1, true);
  view.setUint32(4, indices, true);
  return bytes;
}

const RED = 0xf800;
const BLUE = 0x001f;

function pixel(data: Uint8Array, width: number, x: number, y: number): number[] {
  return [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
}

test("decodes the endpoints and the two colours between them", () => {
  // Pixels 0..3 of the first row use indices 0, 1, 2, 3.
  const { data } = decodeBc1({ width: 4, height: 4, data: block(RED, BLUE, 0b11100100) });
  assert.deepEqual(pixel(data, 4, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixel(data, 4, 1, 0), [0, 0, 255, 255]);
  assert.deepEqual(pixel(data, 4, 2, 0), [170, 0, 85, 255]);
  assert.deepEqual(pixel(data, 4, 3, 0), [85, 0, 170, 255]);
});

test("with c0 <= c1, index 2 is the midpoint and index 3 transparent black", () => {
  const { data } = decodeBc1({ width: 4, height: 4, data: block(BLUE, RED, 0b11100100) });
  assert.deepEqual(pixel(data, 4, 2, 0), [127, 0, 127, 255]);
  assert.deepEqual(pixel(data, 4, 3, 0), [0, 0, 0, 0]);
});

test("places blocks left to right, then top to bottom", () => {
  const two = new Uint8Array(16);
  two.set(block(RED, RED, 0), 0);
  two.set(block(BLUE, BLUE, 0), 8);
  const { data, width, bytesPerRow } = decodeBc1({ width: 8, height: 4, data: two });
  assert.deepEqual([width, bytesPerRow], [8, 32]);
  assert.deepEqual(pixel(data, 8, 3, 3), [255, 0, 0, 255]);
  assert.deepEqual(pixel(data, 8, 4, 0), [0, 0, 255, 255]);
});

test("a truncated level is an AssetError", () => {
  assert.throws(() => decodeBc1({ width: 8, height: 8, data: new Uint8Array(8) }), AssetError);
});

// A BC2 or BC3 block: 8 bytes of alpha, then a colour block.
function withAlpha(alpha: number[], colour: Uint8Array): Uint8Array {
  return Uint8Array.from([...alpha, ...colour]);
}

test("BC2 takes each pixel's alpha from its 4-bit value", () => {
  // Pixel 0 alpha 0xf, pixel 1 alpha 0x0, pixel 2 alpha 0x8.
  const alpha = [0x0f, 0x08, 0, 0, 0, 0, 0, 0];
  const { data } = decodeBc2({ width: 4, height: 4, data: withAlpha(alpha, block(RED, RED, 0)) });
  assert.deepEqual(
    [pixel(data, 4, 0, 0)[3], pixel(data, 4, 1, 0)[3], pixel(data, 4, 2, 0)[3]],
    [255, 0, 136],
  );
});

test("BC2 and BC3 use four colours even when c0 <= c1", () => {
  const alpha = [255, 255, 0, 0, 0, 0, 0, 0];
  const { data } = decodeBc3({
    width: 4,
    height: 4,
    data: withAlpha(alpha, block(BLUE, RED, 0b11000000)),
  });
  assert.deepEqual(pixel(data, 4, 3, 0), [170, 0, 85, 255]);
});

test("BC3 interpolates eight alpha values when a0 > a1", () => {
  // Indices of pixels 0..3: 0, 1, 2, 7 (3 bits each).
  const indices = 0 | (1 << 3) | (2 << 6) | (7 << 9);
  const alpha = [200, 60, indices & 0xff, (indices >> 8) & 0xff, 0, 0, 0, 0];
  const { data } = decodeBc3({ width: 4, height: 4, data: withAlpha(alpha, block(RED, RED, 0)) });
  const alphas = [0, 1, 2, 3].map((x) => pixel(data, 4, x, 0)[3]);
  assert.deepEqual(alphas, [200, 60, 180, 80]);
});

test("BC3 with a0 <= a1 has six values, then 0 and 255", () => {
  const indices = (6 << 0) | (7 << 3);
  const alpha = [10, 20, indices & 0xff, (indices >> 8) & 0xff, 0, 0, 0, 0];
  const { data } = decodeBc3({ width: 4, height: 4, data: withAlpha(alpha, block(RED, RED, 0)) });
  assert.deepEqual([pixel(data, 4, 0, 0)[3], pixel(data, 4, 1, 0)[3]], [0, 255]);
});

test("BC3 reads the index that straddles the two index words", () => {
  // Pixel 10 uses bits 30..32: the top two of the first word and one of the next.
  const bits = 5n << 30n;
  const alpha = [
    200,
    60,
    ...[0, 1, 2, 3, 4, 5].map((i) => Number((bits >> BigInt(8 * i)) & 0xffn)),
  ];
  const { data } = decodeBc3({ width: 4, height: 4, data: withAlpha(alpha, block(RED, RED, 0)) });
  assert.equal(pixel(data, 4, 2, 2)[3], Math.floor((3 * 200 + 4 * 60) / 7));
});

test("knows a decoder for BC1 to BC3 and none for others", () => {
  assert.equal(bcDecoder("bc3-rgba-unorm"), decodeBc3);
  assert.equal(bcDecoder("bc7-rgba-unorm"), null);
});
