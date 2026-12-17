import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mipChain,
  type RgbaImage,
  readKtx2,
  type TextureFormat,
} from "../../../../renderer/ts/assets/src/index.ts";
import { installed, picture } from "../testing/encoders.ts";
import { EncodePool } from "./encode-pool.ts";
import { type Encoders, encodeLevel } from "./encoders.ts";
import { psnr } from "./images.ts";
import { type Made, makeVariants } from "./variants.ts";

// Full and half of one picture's mip chain in `format`, made by a pool of two processes.
async function fullAndHalf(enc: Encoders, image: RgbaImage, format: TextureFormat) {
  const pool = new EncodePool(enc, 2);
  try {
    const [full, half] = await makeVariants(
      pool,
      [mipChain(image)],
      format,
      ["full", "half"],
      false,
    );
    return { full: full as Made, half: half as Made };
  } finally {
    pool.close();
  }
}

const levelsOf = (made: Made) => readKtx2(made.file).levels.map((l) => l.data);

test("half is full without its level 0, with the error at its own first level", async (t) => {
  const enc = installed();
  if (!enc) return t.skip("encoders not installed (scripts/install-texture-tools.sh)");
  const image = picture(64, 32);
  const { full, half } = await fullAndHalf(enc, image, "astc-8x8-unorm");
  assert.deepEqual(levelsOf(half), levelsOf(full).slice(1));
  assert.equal(half.variant.width, 32);
  const second = mipChain(image)[1] as RgbaImage;
  const alone = encodeLevel(enc, second, "astc-8x8-unorm", { rgbOnly: false, decode: true });
  assert.deepEqual(half.variant.psnr, psnr(second, alone.decoded as RgbaImage));
});

test("an image encoded in strips has the whole image's blocks", async (t) => {
  const enc = installed();
  if (!enc) return t.skip("encoders not installed (scripts/install-texture-tools.sh)");
  const image = picture(512, 1032); // three strips, the last one block row high
  for (const format of ["astc-8x8-unorm", "etc2-rgba8unorm"] as const) {
    const { full } = await fullAndHalf(enc, image, format);
    const whole = encodeLevel(enc, image, format, { rgbOnly: false, decode: false });
    assert.deepEqual(levelsOf(full)[0], whole.blocks, format);
  }
});
