import assert from "node:assert/strict";
import { test } from "node:test";
import { percentiles } from "./key-check.mjs";

test("the percentiles are of the times that came; the others are counted as failed", () => {
  const times = [...Array.from({ length: 100 }, (_, i) => i + 1), null];
  assert.deepEqual(percentiles(times), { n: 100, failed: 1, p50: 50, p90: 90, p99: 99, max: 100 });
});

test("no times have no percentiles", () => {
  assert.deepEqual(percentiles([null]), {
    n: 0,
    failed: 1,
    p50: null,
    p90: null,
    p99: null,
    max: null,
  });
});
