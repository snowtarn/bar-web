import assert from "node:assert/strict";
import { test } from "node:test";
import { installed, picture } from "../testing/encoders.ts";
import { astcencArgs, encodeLevel, etcpakArgs } from "./encoders.ts";
import { psnr } from "./images.ts";

// A smooth 20x12 picture (not a multiple of 8 or 4 rows: partial blocks).
const IMAGE = picture(20, 12);

test("astcenc compresses linear LDR at the block size, RGB-only without alpha", () => {
  assert.deepEqual(astcencArgs("a.png", "b.astc", 8, "-medium", true), [
    "-cl",
    "a.png",
    "b.astc",
    "8x8",
    "-medium",
    "-esw",
    "rgb1",
  ]);
  assert.deepEqual(etcpakArgs("a.png", "b.pvr", "etc2_rgba"), [
    "-c",
    "etc2_rgba",
    "a.png",
    "b.pvr",
  ]);
});

test("each phone format encodes a picture into whole blocks, and decodes close to it", (t) => {
  const enc = installed();
  if (!enc) return t.skip("encoders not installed (scripts/install-texture-tools.sh)");
  const expected = {
    "astc-8x8-unorm": 6 * 16,
    "etc2-rgb8unorm": 15 * 8,
    "etc2-rgba8unorm": 15 * 16,
  };
  for (const [format, bytes] of Object.entries(expected)) {
    const out = encodeLevel(enc, IMAGE, format as keyof typeof expected, {
      rgbOnly: false,
      decode: true,
    });
    assert.equal(out.blocks.length, bytes, format);
    assert.ok(out.decoded);
    assert.ok(Math.min(...psnr(IMAGE, out.decoded)) > 30, `${format}: ${psnr(IMAGE, out.decoded)}`);
  }
});
