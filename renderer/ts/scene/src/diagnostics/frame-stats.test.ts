import assert from "node:assert/strict";
import { test } from "node:test";
import { FrameStats, percentile } from "./frame-stats.ts";

test("summarises mean, median, 99th percentile and maximum", () => {
  const stats = new FrameStats(1000);
  for (let i = 1; i <= 100; i++) stats.add(i);
  assert.deepEqual(stats.summary(), { count: 100, meanMs: 50.5, p50Ms: 50, p99Ms: 99, maxMs: 100 });
});

test("keeps only as many samples as it has room for", () => {
  const stats = new FrameStats(2);
  for (const ms of [1, 2, 3]) stats.add(ms);
  assert.equal(stats.summary().count, 2);
});

test("an empty record summarises to zeros", () => {
  assert.deepEqual(new FrameStats(4).summary(), {
    count: 0,
    meanMs: 0,
    p50Ms: 0,
    p99Ms: 0,
    maxMs: 0,
  });
});

test("percentile takes the nearest rank", () => {
  assert.equal(percentile(Float64Array.of(1, 2, 3, 4), 0.5), 2);
  assert.equal(percentile(Float64Array.of(1, 2, 3, 4), 0.99), 4);
});
