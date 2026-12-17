import assert from "node:assert/strict";
import { test } from "node:test";
import {
  groundChoice,
  groundDownloadBytes,
  networkHints,
  stepUpLater,
  throughputMbps,
} from "./ground-level.mjs";

const entry = (requestStart, responseEnd, transferSize) => ({
  requestStart,
  responseEnd,
  transferSize,
});

test("the rate is the bytes over the time a download was under way", () => {
  // 1 MB in 1 s, then 1 MB in the next second: 16 Mbit in 2 s
  const entries = [entry(0, 1000, 1e6), entry(1000, 2000, 1e6)];
  assert.equal(throughputMbps(entries), 8);
});

test("overlapping downloads count their time once", () => {
  const entries = [entry(0, 1000, 1e6), entry(500, 1000, 1e6)];
  assert.equal(throughputMbps(entries), 16);
});

test("cached files, and too little to tell, give no rate", () => {
  assert.equal(throughputMbps([entry(0, 1000, 0)]), null);
  assert.equal(throughputMbps([entry(0, 1000, 1000)]), null);
  assert.equal(throughputMbps([entry(0, 100, 1e6)]), null);
});

test("the network's hints, or none", () => {
  assert.equal(networkHints(undefined), null);
  const hints = networkHints({ saveData: true, effectiveType: "3g", downlink: 1.5 });
  assert.deepEqual(hints, { saveData: true, effectiveType: "3g", downlinkMbps: 1.5 });
  assert.equal(networkHints({ downlink: 0 }).downlinkMbps, null);
});

test("the ground's download is the stored bytes of its group", () => {
  const files = [
    { group: "ground", bytes: 10 },
    { group: "models", bytes: 99 },
    { group: "ground", bytes: 5 },
  ];
  assert.equal(groundDownloadBytes({ files }), 15);
});

test("the ground's choice: full takes the files' size, reduced the phone set's half size", () => {
  assert.deepEqual(groundChoice("full"), { size: "full" });
  assert.deepEqual(groundChoice("reduced"), { path: "phone", size: "half" });
  assert.deepEqual(groundChoice("none"), groundChoice("reduced"));
});

// A window whose interval runs when `tick()` is called.
function ticking() {
  let fn = null;
  return {
    setInterval(f) {
      fn = f;
      return 1;
    },
    clearInterval() {
      fn = null;
    },
    tick: () => fn?.(),
    get running() {
      return fn !== null;
    },
  };
}

test("an automatic ground is judged again on each tick, loaded when it goes up, until full", () => {
  const win = ticking();
  const answers = [false, true];
  let level = "none";
  const loads = [];
  stepUpLater(
    () => {
      const up = answers.shift() ?? false;
      if (up) level = "full";
      return up;
    },
    () => loads.push(level),
    { everyMs: 1, times: 10, isFull: () => level === "full", win },
  );
  win.tick();
  win.tick();
  assert.deepEqual(loads, ["full"]);
  assert.equal(win.running, false);
});

test("judging again stops after its number of times", () => {
  const win = ticking();
  stepUpLater(
    () => false,
    () => {},
    { everyMs: 1, times: 2, isFull: () => false, win },
  );
  win.tick();
  assert.equal(win.running, true);
  win.tick();
  assert.equal(win.running, false);
});
