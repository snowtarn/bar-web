import assert from "node:assert/strict";
import { test } from "node:test";
import { inParallel } from "./parallel.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("results come in the items' order, whatever finishes first", async () => {
  const results = await inParallel([30, 1, 10], 3, async (ms) => {
    await pause(ms);
    return ms * 2;
  });
  assert.deepEqual(results, [60, 2, 20]);
});

test("no more than the limit run at once", async () => {
  let running = 0;
  let most = 0;
  await inParallel([1, 2, 3, 4, 5, 6], 2, async () => {
    most = Math.max(most, ++running);
    await pause(5);
    running--;
  });
  assert.equal(most, 2);
});

test("no items, no work", async () => {
  assert.deepEqual(await inParallel([], 4, async () => 1), []);
});

test("a failure rejects", async () => {
  await assert.rejects(
    inParallel([1, 2], 2, async (n) => {
      if (n === 2) throw new Error("boom");
      return n;
    }),
    /boom/,
  );
});
