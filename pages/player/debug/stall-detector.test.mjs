import assert from "node:assert/strict";
import { test } from "node:test";
import { StallDetector } from "./stall-detector.mjs";

test("frames on time are not stalls", () => {
  const d = new StallDetector();
  d.reset(0);
  assert.equal(d.frameDrawn(16), null);
  assert.equal(d.frameDrawn(40), null);
});

test("a frame more than 100 ms after the one before is a slow frame", () => {
  const d = new StallDetector();
  d.reset(0);
  assert.deepEqual(d.frameDrawn(250), { kind: "slow-frame", gapMs: 250 });
  assert.equal(d.frameDrawn(266), null);
});

test("no frame for over a second while playing is said once, then the slow frame says how long", () => {
  const d = new StallDetector();
  d.reset(0);
  assert.equal(d.check(900, true), null);
  assert.deepEqual(d.check(1100, true), { kind: "no-frame", sinceMs: 1100 });
  assert.equal(d.check(2000, true), null, "said once");
  assert.deepEqual(d.frameDrawn(3000), { kind: "slow-frame", gapMs: 3000 });
  assert.equal(d.check(3500, true), null);
});

test("nothing is a stall while not playing", () => {
  const d = new StallDetector();
  d.reset(0);
  assert.equal(d.check(5000, false), null);
});

test("a reset forgives the time before it", () => {
  const d = new StallDetector();
  d.reset(0);
  d.reset(4000);
  assert.equal(d.check(4500, true), null);
  assert.equal(d.frameDrawn(4050), null);
});
