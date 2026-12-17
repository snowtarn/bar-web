import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall, NO_ALLOCATION } from "../../../renderer/ts/scene/src/testing/alloc-meter.ts";
import { FrameHistory, frameTicker, ratePerSecond } from "./frame-history.mjs";

// A history of frames at these intervals (ms) after a first frame at 0.
function historyOf(intervals, size = 4) {
  const h = new FrameHistory(size);
  let now = 0;
  h.add(now);
  for (const dt of intervals) {
    now += dt;
    h.add(now);
  }
  return h;
}

// A display frame's time each call, 17 ms apart. Whole numbers: a fractional time
// passed to a function is boxed by V8 (16 bytes), as the browser's own
// requestAnimationFrame timestamp already is before the overlay sees it.
function frameClock() {
  let now = 0;
  return () => {
    now += 17;
    return now;
  };
}

const kept = (h) => Array.from({ length: h.count }, (_, i) => h.at(i));

test("it keeps the last intervals, oldest first", () => {
  assert.deepEqual(kept(historyOf([10, 20, 30, 40, 50, 60])), [30, 40, 50, 60]);
});

test("mean and longest frame time", () => {
  const h = historyOf([10, 20, 30]);
  assert.equal(h.meanMs(), 20);
  assert.equal(h.maxMs(), 30);
  assert.equal(new FrameHistory().meanMs(), 0);
  const wrapped = historyOf([10, 20, 30, 40, 50, 60]); // the ring has gone round
  assert.equal(wrapped.meanMs(), 45);
  assert.equal(wrapped.maxMs(), 60);
});

test("a gap of a second or more (a hidden page) is not a frame time", () => {
  assert.deepEqual(kept(historyOf([16, 5000, 17])), [16, 17]);
});

test("rates per second between two readings", () => {
  assert.equal(ratePerSecond({ at: 0, value: 100 }, 500, 130), 60);
  assert.equal(ratePerSecond(null, 500, 130), null);
});

test("recording a frame allocates nothing", () => {
  const h = new FrameHistory();
  const clock = frameClock();
  const bytes = bytesPerCall(() => h.add(clock()));
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per frame`);
});

test("the overlay's frame step allocates nothing between its refreshes", () => {
  const clock = frameClock();
  const tick = frameTicker(new FrameHistory(), Number.POSITIVE_INFINITY, () => {});
  const bytes = bytesPerCall(() => tick(clock()));
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per frame`);
});

test("the overlay refreshes only every so often", () => {
  const refreshed = [];
  const tick = frameTicker(new FrameHistory(), 250, (now) => refreshed.push(now));
  for (let now = 0; now <= 600; now += 50) tick(now);
  assert.deepEqual(refreshed, [0, 250, 500]);
});
