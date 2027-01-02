// The page's brotli and Node's give the same bytes: recordings made by either are compared by hash.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compressorNamed } from "../../../tools/replay/src/encode/compress.ts";
import { brotliEncoder } from "./brotli.mjs";

const pack = await brotliEncoder(readFileSync(new URL("./brotli.wasm", import.meta.url)));

const numbers = (length) => Uint8Array.from({ length }, (_, i) => (i * i) >> 7);

const CASES = {
  nothing: new Uint8Array(),
  "a byte": Uint8Array.of(7),
  text: readFileSync(new URL(import.meta.url)),
  "two megabytes": numbers(2_000_000),
};

for (const [name, bytes] of Object.entries(CASES))
  test(`${name} packs as Node's brotli packs it`, async () => {
    const nodes = await compressorNamed("brotli-9").compress(bytes);
    assert.deepEqual(Buffer.from(pack(bytes, 9)), Buffer.from(nodes));
  });
