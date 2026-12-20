import assert from "node:assert/strict";
import { test } from "node:test";
import { readDds } from "./dds.ts";
import { PREVIEW_MIN_BYTES, previewOf, previewUrl } from "./previews.ts";
import { buildDds } from "./testing/fixtures.ts";

const entry = (path: string, bytes: number, group = "models") => ({
  path,
  url: "pool/f1/ea8c009c3eefda4adea7dc0ee06099.gz",
  bytes,
  group,
});

test("a large unit DDS texture has a preview named after its file", () => {
  assert.equal(
    previewUrl(entry("unittextures/cor_color.dds", 5_612_276)),
    "preview/512/pool/f1/ea8c009c3eefda4adea7dc0ee06099.gz",
  );
});

test("small textures, other formats and other groups have none", () => {
  assert.equal(previewUrl(entry("unittextures/xmasball.dds", PREVIEW_MIN_BYTES - 1)), null);
  assert.equal(previewUrl(entry("unittextures/aleppo.tga", 1_456_788)), null);
  assert.equal(previewUrl(entry("luaui/images/atlas.dds", 954_296, "effects")), null);
});

// A 2048-texel BC1 texture with every level: 8 bytes a block.
function bc1(size: number): Uint8Array {
  let bytes = 0;
  let levels = 0;
  for (let side = size; side >= 1; side >>= 1, levels++) bytes += Math.max(1, side / 4) ** 2 * 8;
  return buildDds({ format: "DXT1", width: size, height: size, mips: levels, dataBytes: bytes });
}

test("a preview is the texture's levels from 512 texels down, as they are", () => {
  const original = bc1(2048);
  const preview = readDds(previewOf(original));
  assert.equal(preview.width, 512);
  assert.equal(preview.levels.length, 10);
  const from = readDds(original).levels[2];
  const at = preview.levels[0];
  assert.ok(from && at);
  assert.deepEqual(
    previewOf(original).subarray(at.offset, at.offset + at.byteLength),
    original.subarray(from.offset, from.offset + from.byteLength),
  );
});

test("a file that is not a DDS texture is its own preview", () => {
  const bytes = new TextEncoder().encode("not a texture");
  assert.equal(previewOf(bytes), bytes);
});
