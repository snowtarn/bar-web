import assert from "node:assert/strict";
import { test } from "node:test";
import { type KeyframeLayout, projectileMotion } from "./projectile-motion.ts";

// A keyframe one float in (its frame first): position, velocity, acceleration.
const LAYOUT: KeyframeLayout = { position: 1, velocity: 4, acceleration: 7 };
const KEYFRAME = Float32Array.of(0, 10, 100, 0, 2, 0, 1, 0, -1, 0);

function motion(k: number, rate: boolean): number[] {
  const out = new Float32Array(6);
  projectileMotion(KEYFRAME, 0, LAYOUT, k, out, rate);
  return [...out];
}

test("at the keyframe, a projectile is where it was and moves at velocity + acceleration / 2", () => {
  assert.deepEqual(motion(0, true), [10, 100, 0, 2, -0.5, 1]);
});

test("each frame, the acceleration is added before the move", () => {
  // velocity 2, 0, 1 then 2, -1, 1 and 2, -2, 1: the place after two moves.
  assert.deepEqual(motion(2, true), [14, 97, 2, 2, -2.5, 1]);
});

test("without the rate, only the place is written", () => {
  assert.deepEqual(motion(2, false), [14, 97, 2, 0, 0, 0]);
});

test("the keyframe is read from `at` on", () => {
  const data = new Float32Array(20);
  data.set(KEYFRAME, 10);
  const out = new Float32Array(3);
  projectileMotion(data, 10, LAYOUT, 2, out, false);
  assert.deepEqual([...out], [14, 97, 2]);
});
