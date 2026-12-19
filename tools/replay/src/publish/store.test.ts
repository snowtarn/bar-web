import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { brotliCompressSync } from "node:zlib";
import { tempDir } from "../common/testing.ts";
import { FolderStore, headersOf, IMMUTABLE, SHORT, type Store } from "./store.ts";

test("a .br file is served with its encoding, a lasting one for a year", () => {
  assert.deepEqual(headersOf("r/header.f6.bin.br", true), {
    contentType: "application/octet-stream",
    contentEncoding: "br",
    cacheControl: `${IMMUTABLE}, no-transform`,
  });
});

test("a manifest that may change again is JSON, cached for a minute", () => {
  assert.deepEqual(headersOf("r/manifest.json", false), {
    contentType: "application/json",
    cacheControl: SHORT,
  });
});

test("a folder's file is read as served, its encoding undone, and written as stored", async () => {
  const root = tempDir();
  const store: Store = new FolderStore(root);
  const text = new TextEncoder().encode("heights");
  await store.write("a/b.bin.br", brotliCompressSync(text), true);
  assert.deepEqual(await store.read("a/b.bin.br"), text);
  assert.deepEqual(readFileSync(join(root, "a/b.bin.br")), brotliCompressSync(text));
  assert.equal(existsSync(join(root, "a/b.bin.br.partial")), false);
  assert.equal(await store.read("a/none.json"), null);
  assert.equal(await store.has("a/b.bin.br"), true);
});
