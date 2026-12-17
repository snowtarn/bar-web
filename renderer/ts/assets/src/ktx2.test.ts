import assert from "node:assert/strict";
import { test } from "node:test";
import { AssetError } from "./errors.ts";
import { isKtx2, readKtx2, writeKtx2 } from "./ktx2.ts";

// Levels of `size` texels a side down to 1x1, each block filled with its level's number.
function levels(size: number, blockSize: number, blockBytes: number, layers = 1): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let s = size, mip = 0; ; s = Math.max(1, s >> 1), mip++) {
    const blocks = Math.ceil(s / blockSize) ** 2;
    out.push(new Uint8Array(blocks * blockBytes * layers).fill(mip + 1));
    if (s === 1) return out;
  }
}

test("an ASTC 8x8 texture reads back as written, level 0 first", () => {
  const written = levels(32, 8, 16);
  const texture = readKtx2(writeKtx2("astc-8x8-unorm", 32, 32, 1, written));
  assert.equal(texture.format, "astc-8x8-unorm");
  assert.equal(texture.layers, 1);
  assert.deepEqual(
    texture.levels.map((l) => [l.width, l.bytesPerRow, l.rowsPerImage, l.data[0]]),
    [
      [32, 64, 4, 1],
      [16, 32, 2, 2],
      [8, 16, 1, 3],
      [4, 16, 1, 4],
      [2, 16, 1, 5],
      [1, 16, 1, 6],
    ],
  );
});

test("an ETC2 RGB array texture keeps every layer in each level", () => {
  const written = levels(8, 4, 8, 3);
  const texture = readKtx2(writeKtx2("etc2-rgb8unorm", 8, 8, 3, written));
  assert.equal(texture.layers, 3);
  assert.deepEqual(
    texture.levels.map((l) => l.data.length),
    written.map((l) => l.length),
  );
});

test("level data is aligned to the block size", () => {
  const texture = readKtx2(writeKtx2("etc2-rgba8unorm", 16, 16, 1, levels(16, 4, 16)));
  for (const level of texture.levels) assert.equal(level.offset % 16, 0);
});

test("other files are told apart and refused", () => {
  assert.equal(isKtx2(new Uint8Array([0x44, 0x44, 0x53, 0x20])), false);
  assert.throws(() => readKtx2(new Uint8Array(100)), AssetError);
});

test("a truncated or inconsistent file throws AssetError", () => {
  const file = writeKtx2("astc-4x4-unorm", 8, 8, 1, levels(8, 4, 16));
  assert.throws(() => readKtx2(file.subarray(0, file.length - 1)), AssetError);
  const wrongSize = new Uint8Array(file);
  new DataView(wrongSize.buffer).setUint32(20, 16, true); // width 16 but level 0 of 8x8
  assert.throws(() => readKtx2(wrongSize), AssetError);
});
