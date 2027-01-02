import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { MAX_JSON_BYTES, unpacked } from "./unpack.mjs";

const bytes = Uint8Array.of(1, 2, 3, 4, 5);
const bufferOf = (view) => new Uint8Array(view).buffer;
const unpack = (name, view) => unpacked(name, bufferOf(view));

test("a file comes out the same however it was handed over", async () => {
  assert.deepEqual(await unpack("a.bin.br", bytes), bytes);
  assert.deepEqual(await unpack("a.bin.br", gzipSync(bytes)), bytes);
  assert.deepEqual(await unpack("a.gz", gzipSync(bytes)), bytes);
});

test("Brotli is unpacked where the browser can", async (t) => {
  try {
    new DecompressionStream("brotli");
  } catch {
    return t.skip("not here");
  }
  assert.deepEqual(await unpack("a.bin.br", brotliCompressSync(bytes)), bytes);
});

test("an empty file is one", async () => {
  assert.equal((await unpack("worlds/0.bin", new Uint8Array(0))).length, 0);
});

test("a file that unpacks to too much is given up on the way", async () => {
  const bomb = gzipSync(new Uint8Array(MAX_JSON_BYTES + 1));
  assert.ok(bomb.length < 100_000);
  await assert.rejects(unpack("stats.json", bomb), /more than/);
});
