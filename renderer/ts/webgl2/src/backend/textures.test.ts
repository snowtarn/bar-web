import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { GL_COMPRESSED_RGB8_ETC2, GL_COMPRESSED_RGBA_S3TC_DXT1 } from "./formats.ts";
import { uploadTiles } from "./textures.ts";

const PHONE = { s3tc: false, astc: true, etc2: true, anisotropy: 1 };
const DESKTOP = { s3tc: true, astc: false, etc2: false, anisotropy: 16 };
const levels = [new Uint8Array(32), new Uint8Array(8)];

test("BC1 tiles go up at the page's size, every page a layer", () => {
  const { gl, calls } = fakeGl();
  uploadTiles(gl, DESKTOP, { pagesX: 2, pagesZ: 1, pageTexels: 8, levels });
  assert.deepEqual(argsOf(calls, "texStorage3D"), [
    ["TEXTURE_2D_ARRAY", 2, GL_COMPRESSED_RGBA_S3TC_DXT1, 8, 8, 2],
  ]);
});

test("the phone set's tiles go up in their format at their own size", () => {
  const { gl, calls } = fakeGl();
  const tiles = {
    pagesX: 2,
    pagesZ: 1,
    pageTexels: 16,
    levels,
    format: "etc2-rgb8unorm",
    size: 8,
  } as const;
  uploadTiles(gl, PHONE, tiles);
  assert.deepEqual(argsOf(calls, "texStorage3D"), [
    ["TEXTURE_2D_ARRAY", 2, GL_COMPRESSED_RGB8_ETC2, 8, 8, 2],
  ]);
  assert.deepEqual(
    argsOf(calls, "compressedTexSubImage3D").map((a) => a.slice(1, 8)),
    [
      [0, 0, 0, 0, 8, 8, 2],
      [1, 0, 0, 0, 4, 4, 2],
    ],
  );
});

test("tiles in a format the context lacks are refused", () => {
  const { gl } = fakeGl();
  const tiles = { pagesX: 1, pagesZ: 1, pageTexels: 8, levels, format: "astc-8x8-unorm" } as const;
  assert.throws(() => uploadTiles(gl, DESKTOP, tiles));
});
