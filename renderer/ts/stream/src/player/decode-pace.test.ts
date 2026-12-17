import assert from "node:assert/strict";
import { test } from "node:test";
import { DecodePace } from "./decode-pace.ts";

const FPS = 30;

// Reports a decoder busy all the time making `rate` frames a second, `waitShare` of that time waiting.
function decodeAt(pace: DecodePace, rate: number, seconds: number, waitShare = 0): void {
  const work = { framesDecoded: 0, decodeMs: 0, waitMs: 0 };
  pace.report({ ...work });
  for (let s = 0; s < seconds; s++) {
    work.framesDecoded += rate;
    work.decodeMs += 1000;
    work.waitMs += 1000 * waitShare;
    pace.report({ ...work });
  }
}

test("no limit until the decoder was measured", () => {
  const pace = new DecodePace();
  assert.equal(pace.speedFor(4, FPS), 4);
});

test("a fast decoder leaves every speed as asked", () => {
  const pace = new DecodePace();
  decodeAt(pace, 900, 5);
  assert.equal(pace.speedFor(16, FPS), 16);
});

test("the phone: about 19 frames a second of work plays at a steady ×0.5", () => {
  const pace = new DecodePace();
  decodeAt(pace, 19, 10);
  assert.equal(pace.speedFor(1, FPS), 0.5);
  assert.equal(pace.speedFor(0.5, FPS), 0.5);
});

test("waiting for the network is not the decoder's work", () => {
  const pace = new DecodePace();
  decodeAt(pace, 36, 10, 0.5); // 36 frames a second of wall time, half of it waiting
  assert.equal(pace.capacity > 70, true);
  assert.equal(pace.speedFor(1, FPS), 1);
});

test("stalls at the limit lower it, quiet reports give it back", () => {
  const pace = new DecodePace();
  decodeAt(pace, 30, 5);
  const before = pace.maxSpeed(FPS);
  for (let t = 0; t < 5000; t += 100) pace.stalled(t); // five counted
  assert.ok(pace.maxSpeed(FPS) < before);
  decodeAt(pace, 30, 30);
  assert.equal(pace.maxSpeed(FPS), before);
});
