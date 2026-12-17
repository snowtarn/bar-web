import assert from "node:assert/strict";
import { test } from "node:test";
import { growthsOf, largestParts, sampleOf } from "./memory-watch.mjs";

const MB = 1024 * 1024;

const sources = (wasmBytes) => ({
  memory: () => ({ buffer: { byteLength: wasmBytes } }),
  viewer: () => ({ gpuMemory: { total: 300 * MB }, units: { frame: 900, count: 12 } }),
  census: { workers: 3 },
  workerCensus: () => ({ workers: 20 }),
});

test("a sample has the linear memory, GPU memory, frame, units and both censuses", () => {
  const sample = sampleOf(sources(512 * MB), 5, { bytes: 2048 * MB, parts: [] });
  assert.deepEqual(sample, {
    t: 5,
    wasmMb: 512,
    gpuMb: 300,
    jsHeapMb: null,
    uaMb: 2048,
    uaParts: [],
    frame: 900,
    units: 12,
    page: { workers: 3 },
    worker: { workers: 20 },
  });
});

test("a sample before the engine and the viewer run has nulls", () => {
  const sample = sampleOf({ memory: () => null, viewer: () => null }, 0, null);
  assert.equal(sample.wasmMb, null);
  assert.equal(sample.frame, null);
  assert.equal(sample.page, null);
});

test("growths are the samples whose linear memory differs from the one before", () => {
  const samples = [128, 128, 512, 512, 1024].map((wasmMb, t) => ({ t, wasmMb }));
  assert.deepEqual(
    growthsOf(samples).map((s) => s.t),
    [0, 2, 4],
  );
});

test("a browser measure's largest parts are named by scope and file", () => {
  const breakdown = [
    { bytes: 10 * MB, attribution: [{ url: "https://x/a/page.html", scope: "Window" }] },
    {
      bytes: 300 * MB,
      attribution: [{ url: "https://x/b/sim-worker.js", scope: "DedicatedWorkerGlobalScope" }],
    },
    { bytes: 5 * MB, attribution: [] },
  ];
  assert.deepEqual(largestParts(breakdown, 2), [
    { name: "DedicatedWorkerGlobalScope sim-worker.js", mb: 300 },
    { name: "Window page.html", mb: 10 },
  ]);
});
