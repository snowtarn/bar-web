import assert from "node:assert/strict";
import { test } from "node:test";
import { FrameMeter, meterFrames } from "./frame-meter.mjs";

const meterOf = (times) => {
  const meter = new FrameMeter();
  for (const ms of times) meter.add(ms);
  return meter;
};

test("the median and the 95th percentile of the frame times, then nothing", () => {
  const meter = meterOf([...Array(90).fill(16.7), ...Array(10).fill(50)]);
  assert.deepEqual(meter.take(), { frames: 100, frame_ms: 16, frame_p95: 50 });
  assert.equal(meter.take(), null);
});

test("a gap of over a second is not a frame; a very long frame counts in the last bin", () => {
  assert.deepEqual(meterOf([16, 5000, 400]).take(), { frames: 2, frame_ms: 16, frame_p95: 249 });
});

test("frames are measured only while the page is visible", () => {
  const document = { hidden: false };
  let next = null;
  const meter = new FrameMeter();
  meterFrames(meter, {
    document,
    requestAnimationFrame: (f) => (next = f),
    cancelAnimationFrame() {},
  });
  next(0);
  next(16);
  document.hidden = true;
  next(500);
  document.hidden = false;
  next(3000);
  next(3020);
  assert.deepEqual(meter.take(), { frames: 2, frame_ms: 16, frame_p95: 20 });
});
