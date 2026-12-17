import assert from "node:assert/strict";
import { test } from "node:test";
import { heaviestRun, mbitPerSecond, quantile, stretches, summarise } from "./stretches.ts";
import { manifestOf } from "./testing.ts";

test("quantiles are taken by nearest rank", () => {
  const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(quantile(sorted, 0.5), 5);
  assert.equal(quantile(sorted, 0.95), 10);
  assert.equal(quantile([], 0.5), 0);
});

test("a summary gives min, median, p95, max and mean", () => {
  assert.deepEqual(summarise([3, 1, 2]), { chunks: 3, min: 1, median: 2, p95: 3, max: 3, mean: 2 });
});

test("1 MB in 8 s needs 1 Mbit/s", () => {
  assert.equal(mbitPerSecond(1e6, 240, 30), 1);
});

test("the heaviest run of chunks is found", () => {
  assert.equal(heaviestRun(manifestOf([1, 9, 9, 1, 5]), 2), 1);
});

test("the stretches start at the opening, the fight and the heaviest minute", () => {
  const m = manifestOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 9, 9, 9, 9, 9, 9, 9, 9]);
  assert.deepEqual(stretches(m, 600), [
    { name: "opening", second: 0 },
    { name: "mid fight", second: 20 },
    { name: "heaviest minute", second: 80 },
  ]);
});
