import assert from "node:assert/strict";
import { test } from "node:test";
import { intervalSummary, rateOf } from "./update-rates.mjs";

test("an interval summary gives the mean, percentiles, largest and long frames", () => {
  const summary = intervalSummary([16, 17, 16, 50, 17]);
  assert.equal(summary.count, 5);
  assert.equal(summary.meanMs, 23.2);
  assert.equal(summary.p50Ms, 17);
  assert.equal(summary.maxMs, 50);
  assert.equal(summary.over25Ms, 1);
});

test("no intervals summarise to zeros", () => {
  assert.deepEqual(intervalSummary([]), {
    count: 0,
    meanMs: 0,
    p50Ms: 0,
    p99Ms: 0,
    maxMs: 0,
    over25Ms: 0,
  });
});

test("a rate counts events per second and the gaps between them", () => {
  const rate = rateOf([0, 250, 500, 750], 1000);
  assert.equal(rate.perSecond, 4);
  assert.equal(rate.gapMs.count, 3);
  assert.equal(rate.gapMs.meanMs, 250);
});
