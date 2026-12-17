import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { PhoneTexture } from "../../../../renderer/ts/assets/src/index.ts";
import { cacheKey, type KeyInput, TextureCache } from "./cache.ts";

const URL = "sha256/ab/abc.gz";

const INPUT: KeyInput = {
  path: "unittextures/arm_color.dds",
  kind: "unit",
  sources: ["pool/12/345.gz"],
  encoders: { astcenc: "5.7.1" },
  quality: "-medium",
  sizes: ["full", "half"],
  formats: null,
};

const TEXTURE: PhoneTexture = {
  path: INPUT.path,
  kind: "unit",
  variants: [
    {
      format: "astc-8x8-unorm",
      size: "full",
      width: 64,
      height: 64,
      layers: 1,
      levels: 7,
      gpuBytes: 100,
      psnr: [40, 40, 40, 40],
      url: URL,
      bytes: 3,
    },
  ],
};

// A cache, a content folder holding the variant's file of `bytes` bytes, and an empty store.
function withDirs(bytes: number, body: (cache: TextureCache, store: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "texture-cache-"));
  try {
    const content = join(root, "content");
    mkdirSync(dirname(join(content, URL)), { recursive: true });
    writeFileSync(join(content, URL), new Uint8Array(bytes));
    body(new TextureCache(join(root, "cache"), [content]), join(root, "store"));
  } finally {
    rmSync(root, { recursive: true });
  }
}

test("the key changes with every input", () => {
  const base = cacheKey(INPUT);
  assert.equal(cacheKey({ ...INPUT }), base);
  assert.notEqual(cacheKey({ ...INPUT, sources: ["pool/12/346.gz"] }), base);
  assert.notEqual(cacheKey({ ...INPUT, quality: "-thorough" }), base);
  assert.notEqual(cacheKey({ ...INPUT, encoders: { astcenc: "5.8.0" } }), base);
  assert.notEqual(cacheKey({ ...INPUT, sizes: ["full"] }), base);
});

test("a texture put is found again, its files copied into the store", () => {
  withDirs(3, (cache, store) => {
    assert.equal(cache.get("k1", store), null);
    cache.put("k1", TEXTURE);
    assert.deepEqual(cache.get("k1", store), TEXTURE);
    assert.ok(existsSync(join(store, URL)));
  });
});

test("an entry whose file is gone or of another size is a miss", () => {
  withDirs(5, (cache, store) => {
    cache.put("k1", TEXTURE);
    assert.equal(cache.get("k1", store), null);
    assert.ok(!existsSync(join(store, URL)));
  });
});
