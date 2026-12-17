import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptsBrotli, compressible, storageCacheControl, Throttle } from "./storage-like.ts";

test("text is compressible, images and precompressed files are not", () => {
  assert.ok(compressible("a/b.mjs"));
  assert.ok(compressible("manifest.json"));
  assert.ok(compressible("build/spring-headless.wasm"));
  assert.ok(!compressible("thumb.png"));
  assert.ok(!compressible("pool/aa/b.gz"));
});

test("pages and the index are asked again, the rest kept an hour", () => {
  assert.equal(storageCacheControl("/site/landing/index.html"), "no-cache");
  assert.equal(storageCacheControl("/site/replays/index.json"), "no-cache");
  assert.equal(storageCacheControl("/site/replays/abc.json"), "public, max-age=3600");
  assert.equal(storageCacheControl("/site/replays/list.json"), "no-cache");
  assert.equal(storageCacheControl("/site/replays/engine-list.json"), "no-cache");
  assert.equal(
    storageCacheControl("/site/replays/pages/0123456789abcdef-a1b2c3.json"),
    "public, max-age=31536000, immutable",
  );
  assert.equal(storageCacheControl("/site/renderer/x.js"), "public, max-age=3600");
});

test("brotli is sent only to a browser that takes it", () => {
  assert.ok(acceptsBrotli("gzip, deflate, br, zstd"));
  assert.ok(!acceptsBrotli("gzip"));
  assert.ok(!acceptsBrotli(undefined));
});

test("the link is shared: pieces wait for those before them", () => {
  const link = new Throttle(1000, 0); // 1000 bytes a second
  assert.equal(link.reserve(500, 0), 500);
  assert.equal(link.reserve(500, 0), 1000); // asked at the same time: after the first
  assert.equal(link.reserve(100, 2000), 100); // the link was free again
});
