import assert from "node:assert/strict";
import { test } from "node:test";
import { collect } from "./body.ts";
import { pack, unpack } from "./packed.ts";

const file = Uint8Array.from({ length: 200_000 }, (_, i) => i % 7);

test("a packed file is smaller, and unpacks to what it was", async () => {
  const kept = await pack(file);
  assert.ok(kept.bytes.length < file.length / 10);
  assert.deepEqual(await collect(unpack(kept.bytes)), file);
});

test("packing reports progress", async () => {
  let progress = 0;
  await pack(file, () => progress++);
  assert.ok(progress > 0);
});
