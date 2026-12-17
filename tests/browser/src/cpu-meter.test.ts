import assert from "node:assert/strict";
import { test } from "node:test";
import { pageReading, processReading, spent } from "./cpu-meter.ts";

test("a page's reading keeps the CPU metrics only", () => {
  const metrics = [
    { name: "ThreadTime", value: 2.5 },
    { name: "Nodes", value: 120 },
    { name: "ProcessTime", value: 4 },
  ];
  assert.deepEqual(pageReading(metrics), { ThreadTime: 2.5, ProcessTime: 4 });
});

test("processes are summed by type, renderers left out", () => {
  const info = [
    { type: "GPU", cpuTime: 1 },
    { type: "renderer", cpuTime: 9 },
    { type: "utility", cpuTime: 0.5 },
    { type: "utility", cpuTime: 0.25 },
  ];
  assert.deepEqual(processReading(info), { GPU: 1, utility: 0.75 });
});

test("what was spent between two readings, a new key counted from 0", () => {
  assert.deepEqual(spent({ GPU: 1 }, { GPU: 1.5, utility: 0.25 }), { GPU: 0.5, utility: 0.25 });
});
