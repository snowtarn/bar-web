import assert from "node:assert/strict";
import { test } from "node:test";
import { MIN_SHADOW_PIXELS, ShadowRanges } from "./shadow-ranges.ts";

const SMALL = MIN_SHADOW_PIXELS / 2;
// Two models, keys 10 and 11, of one and two instances.
const DRAWN = { ranges: Uint32Array.of(10, 0, 1, 11, 1, 2), rangeCount: 2 };

// The ranges that cast, the instances being so many pixels across.
function casting(first: number, second: [number, number], stretch = 1): number[] {
  const s = new ShadowRanges(2);
  s.begin();
  s.add(0, first);
  for (const pixels of second) s.add(1, pixels);
  s.take(DRAWN, stretch, 10);
  return [...s.ranges.subarray(0, s.rangeCount * 3)];
}

test("a model casts if its largest instance is large enough on screen", () => {
  assert.deepEqual(casting(SMALL, [SMALL, 50]), [11, 1, 2]);
  assert.deepEqual(casting(50, [SMALL, SMALL]), [10, 0, 1]);
});

test("under a low sun a smaller model casts", () => {
  assert.deepEqual(casting(SMALL, [0, 0]), []);
  assert.deepEqual(casting(SMALL, [0, 0], 2), [10, 0, 1]);
});
