import assert from "node:assert/strict";
import { test } from "node:test";
import { tileShape } from "./ground-data.ts";
import {
  blockOf,
  copyExtent,
  levelRegion,
  levelSize,
  type TextureData,
  textureSize,
} from "./texture-data.ts";

test("blocks: BC and ETC2 are 4x4 of 8 or 16 bytes, ASTC its own size, RGBA8 a texel", () => {
  assert.deepEqual(blockOf("bc1-rgba-unorm"), { width: 4, height: 4, bytes: 8 });
  assert.deepEqual(blockOf("bc3-rgba-unorm"), { width: 4, height: 4, bytes: 16 });
  assert.deepEqual(blockOf("etc2-rgb8unorm"), { width: 4, height: 4, bytes: 8 });
  assert.deepEqual(blockOf("etc2-rgba8unorm"), { width: 4, height: 4, bytes: 16 });
  assert.deepEqual(blockOf("astc-8x8-unorm"), { width: 8, height: 8, bytes: 16 });
  assert.deepEqual(blockOf("rgba8unorm"), { width: 1, height: 1, bytes: 4 });
});

test("a level smaller than a block is copied as one whole block", () => {
  assert.deepEqual(copyExtent("astc-8x8-unorm", { width: 4, height: 2 }), [8, 8]);
  assert.deepEqual(copyExtent("bc1-rgba-unorm", { width: 2, height: 1 }), [4, 4]);
  assert.deepEqual(copyExtent("rgba8unorm", { width: 3, height: 1 }), [3, 1]);
});

test("tiles are BC1 at the page's size unless they say otherwise", () => {
  const pages = { pagesX: 2, pagesZ: 2, pageTexels: 4096, levels: [] };
  assert.deepEqual(tileShape(pages), { format: "bc1-rgba-unorm", size: 4096 });
  assert.deepEqual(tileShape({ ...pages, format: "astc-8x8-unorm", size: 2048 }), {
    format: "astc-8x8-unorm",
    size: 2048,
  });
});

// A BC1 texture whose levels have the given sizes (no data).
const bc1 = (...sizes: [number, number][]): TextureData => ({
  format: "bc1-rgba-unorm",
  levels: sizes.map(([width, height]) => ({
    width,
    height,
    data: new Uint8Array(0),
    bytesPerRow: 0,
    rowsPerImage: 0,
  })),
});

test("a block-compressed texture is made at its first level's size in whole blocks", () => {
  assert.deepEqual(textureSize(bc1([6144, 4098], [3072, 2049])), [6144, 4100]);
  assert.deepEqual(textureSize(bc1([1024, 1024])), [1024, 1024]);
});

test("levels halve the texture's size, down to 1", () => {
  assert.deepEqual(levelSize([6144, 4100], 1), [3072, 2050]);
  assert.deepEqual(levelSize([4, 2], 3), [1, 1]);
});

test("WebGL writes a level's whole blocks, but no further than the texture's level", () => {
  const size: [number, number] = [6144, 4100];
  const region = (w: number, h: number, mip: number) =>
    levelRegion("bc1-rgba-unorm", { width: w, height: h }, size, mip);
  assert.deepEqual(region(6144, 4098, 0), [6144, 4100]);
  assert.deepEqual(region(3072, 2049, 1), [3072, 2050]);
  assert.deepEqual(region(1536, 1024, 2), [1536, 1024]);
});
