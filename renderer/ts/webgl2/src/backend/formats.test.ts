import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GL_COMPRESSED_RGB8_ETC2,
  GL_COMPRESSED_RGBA_ASTC_8x8,
  GL_COMPRESSED_RGBA_S3TC_DXT5,
  GL_RGBA8,
  glFormat,
} from "./formats.ts";

test("RGBA8 needs no extension", () => {
  assert.deepEqual(glFormat("rgba8unorm", { s3tc: false }), {
    internalFormat: GL_RGBA8,
    compressed: false,
  });
});

test("BC3 is DXT5 with s3tc, and refused without it", () => {
  assert.deepEqual(glFormat("bc3-rgba-unorm", { s3tc: true }), {
    internalFormat: GL_COMPRESSED_RGBA_S3TC_DXT5,
    compressed: true,
  });
  assert.equal(glFormat("bc3-rgba-unorm", { s3tc: false }), null);
});

test("ASTC and ETC2 need their own extensions", () => {
  const phone = { s3tc: false, astc: true, etc2: true };
  assert.deepEqual(glFormat("astc-8x8-unorm", phone), {
    internalFormat: GL_COMPRESSED_RGBA_ASTC_8x8,
    compressed: true,
  });
  assert.deepEqual(glFormat("etc2-rgb8unorm", phone), {
    internalFormat: GL_COMPRESSED_RGB8_ETC2,
    compressed: true,
  });
  assert.equal(glFormat("astc-4x4-unorm", { s3tc: true, astc: false, etc2: true }), null);
  assert.equal(glFormat("etc2-rgba8unorm", { s3tc: true }), null);
});

test("a format WebGL2 has no name for is refused", () => {
  assert.equal(glFormat("bc7-rgba-unorm", { s3tc: true, astc: true, etc2: true }), null);
});
