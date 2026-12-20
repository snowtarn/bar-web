import assert from "node:assert/strict";
import { test } from "node:test";
import { PREVIEW_MIN_BYTES, previewUrl } from "./previews.ts";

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
