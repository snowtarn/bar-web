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
  holes("bc3-rgba-unorm", first, second, ...indices, ...Array(8).fill(0));
const NONE = Array(6).fill(0);

test("plain texels have holes where the alpha is below a half", () => {
  assert.equal(holes("rgba8unorm", 0, 0, 0, 255, 0, 0, 0, 128), false);
  assert.equal(holes("rgba8unorm", 0, 0, 0, 255, 0, 0, 0, 127), true);
});

test("a BC1 block has holes if it has three colours and uses the fourth", () => {
  assert.equal(holes("bc1-rgba-unorm", 1, 0, 1, 0, 0b10_01_10_01, 0, 0, 0), false);
  assert.equal(holes("bc1-rgba-unorm", 1, 0, 1, 0, 0, 0, 0b00_11_00_00, 0), true);
  assert.equal(holes("bc1-rgba-unorm", 2, 0, 1, 0, 255, 255, 255, 255), false);
});

test("a BC3 block has holes if an end is below a half, or it uses the alpha 0", () => {
  assert.equal(bc3(255, 254, [255, 255, 255, 255, 255, 255]), false);
  assert.equal(bc3(255, 100, NONE), true);
  assert.equal(bc3(254, 255, NONE), false);
  assert.equal(bc3(254, 255, [0, 0, 0, 0b110, 0, 0]), true);
});

test("a format that is not read may have holes", () => {
  assert.equal(holes("bc7-rgba-unorm", 255), true);
});
