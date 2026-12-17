import assert from "node:assert/strict";
import { test } from "node:test";
import type { Compressor } from "./compress.ts";
import { compressorNamed } from "./compress.ts";
import { CompressPool } from "./compress-pool.ts";

const sample = (seed: number) => Uint8Array.from({ length: 5000 }, (_, i) => (i * seed) % 251);

test("files come back compressed as the compressor would", async () => {
  const pool = new CompressPool("zstd-3", 2);
  const files = [1, 2, 3, 4, 5].map(sample);
  const got = await Promise.all(files.map((f) => pool.compress(f)));
  const expected = await Promise.all(files.map((f) => compressorNamed("zstd-3").compress(f)));
  assert.deepEqual(got.map(Buffer.from), expected.map(Buffer.from));
});

test("an unknown compressor fails at once", () => {
  assert.throws(() => new CompressPool("lzma-9"), /no compressor/);
});

// A pool whose compressor never finishes a file until it is told to; counts the ones started.
function gated(threads: number) {
  const pool = new CompressPool("none", threads);
  const finish: (() => void)[] = [];
  const state = { started: 0 };
  const compressor: Compressor = {
    name: "gated",
    compress: (bytes) => {
      state.started++;
      return new Promise((resolve) => finish.push(() => resolve(bytes)));
    },
  };
  Object.assign(pool, { compressor });
  return { pool, state, finishOne: () => finish.shift()?.() };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("no more files run at a time than there are threads; the others wait", async () => {
  const { pool, state, finishOne } = gated(2);
  const all = [1, 2, 3, 4, 5].map((seed) => pool.compress(sample(seed)));
  await settle();
  assert.equal(state.started, 2);
  finishOne();
  await settle();
  assert.equal(state.started, 3);
  for (let i = 0; i < 4; i++) {
    finishOne();
    await settle();
  }
  await Promise.all(all);
  assert.equal(state.started, 5);
});

test("drained waits until at most twice the threads are running or waiting", async () => {
  const { pool, finishOne } = gated(1);
  const all = [1, 2, 3, 4].map((seed) => pool.compress(sample(seed)));
  let drained = false;
  const waiter = pool.drained().then(() => {
    drained = true;
  });
  await settle();
  assert.equal(drained, false);
  finishOne();
  await settle();
  assert.equal(drained, false); // three left
  finishOne();
  await waiter; // two left
  for (let i = 0; i < 2; i++) {
    finishOne();
    await settle();
  }
  await Promise.all(all);
});
