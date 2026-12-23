import assert from "node:assert/strict";
import { test } from "node:test";
import { writeKtx2 } from "../../../renderer/ts/assets/dist/index.js";
import { buildDds } from "../../../renderer/ts/assets/src/testing/fixtures.ts";
import { decalAssets } from "./model-assets.mjs";
import { phoneTextures } from "./phone-textures.mjs";

const CRATERS = "luaui/images/decals_gl4/decalsgl4_atlas_diffuse.dds";
const LIST = {
  files: [{ path: CRATERS, url: "sha256/aa/original.gz", bytes: 9, group: "effects" }],
};
const VARIANT = { format: "astc-8x8-unorm", size: "full", url: "sha256/bb/astc.gz", bytes: 3 };
const WITH_CRATERS = { original: { path: CRATERS, kind: "decal", variants: [VARIANT] } };
const FILES = {
  "sha256/aa/original.gz": buildDds({
    width: 8,
    height: 8,
    mips: 1,
    format: "DXT5",
    dataBytes: 64,
  }),
  "sha256/bb/astc.gz": writeKtx2("astc-8x8-unorm", 8, 8, 1, [new Uint8Array(16)]),
};
const PHONE = { bc: false, astc: true, etc2: true };

// The format a device with `caps` gets the craters' atlas in, from a recording whose set has `textures`.
async function craterFormat(textures, caps) {
  const fetchSet = async () => Response.json({ textures });
  const { list } = await phoneTextures("http://data/recording/", LIST, caps, {}, fetchSet);
  const atlas = await decalAssets(null, caps).parseAtlas(FILES[list.files[0].url]);
  return atlas.format;
}

test("a phone reads the craters' compressed atlas where the recording has one", async () => {
  assert.equal(await craterFormat(WITH_CRATERS, PHONE), "astc-8x8-unorm");
});

test("a phone decodes the original atlas of a recording without one", async () => {
  assert.equal(await craterFormat({}, PHONE), "rgba8unorm");
});

test("a device with BC keeps the original atlas", async () => {
  assert.equal(await craterFormat(WITH_CRATERS, { ...PHONE, bc: true }), "bc3-rgba-unorm");
});
