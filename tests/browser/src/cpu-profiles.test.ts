import assert from "node:assert/strict";
import { test } from "node:test";
import { type CpuProfile, sampledTime, selfTimes } from "./cpu-profiles.ts";

const frame = (functionName: string, url = "", lineNumber = 0) => ({
  functionName,
  url,
  lineNumber,
});

// Nodes 1 (root), 2 (idle) and 3, 4 (two functions); samples with their time in microseconds.
function profile(samples: [number, number][]): CpuProfile {
  return {
    nodes: [
      { id: 1, callFrame: frame("(root)") },
      { id: 2, callFrame: frame("(idle)") },
      { id: 3, callFrame: frame("loadModel", "http://localhost/engine.js?v=1", 9) },
      { id: 4, callFrame: frame("", "http://localhost/worker.mjs", 0) },
    ],
    samples: samples.map(([node]) => node),
    timeDeltas: samples.map(([, us]) => us),
    startTime: 0,
    endTime: 10_000,
  };
}

test("self time is summed per function, most first, named with file and line", () => {
  const times = selfTimes(
    profile([
      [3, 2000],
      [4, 1000],
      [3, 3000],
    ]),
  );
  assert.deepEqual(times, [
    { name: "loadModel engine.js:10", ms: 5 },
    { name: "(anonymous) worker.mjs:1", ms: 1 },
  ]);
});

test("only the listed number of functions is kept", () => {
  assert.equal(
    selfTimes(
      profile([
        [3, 2000],
        [4, 1000],
      ]),
      1,
    ).length,
    1,
  );
});

test("the sampled time is the profile's span and idle is V8's idle node", () => {
  assert.deepEqual(
    sampledTime(
      profile([
        [2, 4000],
        [3, 1000],
      ]),
    ),
    { sampledMs: 10, idleMs: 4 },
  );
});

test("a profile without samples has no functions", () => {
  assert.deepEqual(selfTimes({ ...profile([]), samples: undefined, timeDeltas: undefined }), []);
});
