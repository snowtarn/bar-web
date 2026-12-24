import assert from "node:assert/strict";
import { test } from "node:test";
import { hasHoles } from "./texture-holes.ts";

// A texture of one level with this data.
const holes = (format: GPUTextureFormat, ...data: number[]) =>
  hasHoles({
    format,
    levels: [
      { width: 4, height: 4, bytesPerRow: 16, rowsPerImage: 1, data: Uint8Array.from(data) },
    ],
  });
// A BC3 block: its two alphas, six bytes of indices, and any colours.
const bc3 = (first: number, second: number, indices: number[]) =>
  holes("bc3-rgba-unorm", first, second, ...indices, ...NO_COLOUR);
const NONE = Array(6).fill(0);
const ALL_7 = Array(6).fill(255);
const NO_COLOUR = Array(8).fill(0);

test("plain texels have holes where the alpha is below a half", () => {
  assert.equal(holes("rgba8unorm", 0, 0, 0, 255, 0, 0, 0, 128), false);
  assert.equal(holes("rgba8unorm", 0, 0, 0, 255, 0, 0, 0, 127), true);
});

test("a BC1 block has holes if it has three colours and uses the fourth", () => {
  assert.equal(holes("bc1-rgba-unorm", 1, 0, 1, 0, 0b10_01_10_01, 0, 0, 0), false);
  assert.equal(holes("bc1-rgba-unorm", 1, 0, 1, 0, 0, 0, 0b00_11_00_00, 0), true);
  assert.equal(holes("bc1-rgba-unorm", 2, 0, 1, 0, 255, 255, 255, 255), false);
});

test("a BC3 block has holes if a texel's alpha is below a half, whatever its ends are", () => {
  assert.equal(bc3(255, 254, ALL_7), false);
  assert.equal(bc3(255, 0, NONE), false);
  assert.equal(bc3(255, 0, ALL_7), true);
  assert.equal(bc3(0, 255, ALL_7), false);
  assert.equal(bc3(0, 255, NONE), true);
  assert.equal(bc3(255, 255, [0, 0, 0, 0b110, 0, 0]), true);
});

test("a hole behind blocks that are all the same is found", () => {
  const solid = [255, 254, ...NONE, ...NO_COLOUR];
  assert.equal(holes("bc3-rgba-unorm", ...solid, ...solid, 0, 0, ...NONE, ...NO_COLOUR), true);
});

test("a format that is not read may have holes", () => {
  assert.equal(holes("bc7-rgba-unorm", 255), true);
});

test("what a file holds beyond a level smaller than a block is no hole", () => {
  const block = [0, 255, 0b00111111, 0b11110000, 0b00000011, 0, 0, 0, ...NO_COLOUR]; // 2 x 2 texels of index 7
  const level = { bytesPerRow: 16, rowsPerImage: 1, data: Uint8Array.from(block) };
  const sized = (side: number) =>
    hasHoles({ format: "bc3-rgba-unorm", levels: [{ ...level, width: side, height: side }] });
  assert.deepEqual([sized(2), sized(4)], [false, true]);
});
