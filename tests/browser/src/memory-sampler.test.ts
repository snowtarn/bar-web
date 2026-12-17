import assert from "node:assert/strict";
import { test } from "node:test";
import { peakOf, startMemorySampler } from "./memory-sampler.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("the peak is the largest sample, and none without samples", () => {
  assert.equal(
    peakOf([
      { atMs: 0, bytes: 5 },
      { atMs: 1, bytes: 9 },
      { atMs: 2, bytes: 7 },
    ]),
    9,
  );
  assert.equal(peakOf([]), null);
});

test("samples are taken one after another until stopped", async () => {
  const sizes = [100, 300, 200];
  let asked = 0;
  const sampler = startMemorySampler(async () => ({ bytes: sizes[asked++ % 3] }), 1);
  while (asked < 3) await tick();
  const report = await sampler.stop();
  assert.ok(report.samples.length >= 3);
  assert.equal(report.peakBytes, 300);
  assert.equal(report.unavailable, undefined);
});

test("a browser without the measurement says why", async () => {
  const sampler = startMemorySampler(async () => ({ unavailable: "not isolated" }), 1);
  await tick();
  assert.deepEqual(await sampler.stop(), {
    samples: [],
    peakBytes: null,
    unavailable: "not isolated",
  });
});
