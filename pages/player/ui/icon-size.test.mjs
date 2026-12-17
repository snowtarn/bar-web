import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ICON_SCALES,
  keepIconScale,
  keptIconScale,
  percentOf,
  SLIDER,
  scaleOf,
} from "./icon-size.mjs";

function memory() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
}

test("BAR's scale is 100 %", () => {
  assert.equal(percentOf(ICON_SCALES.bar), 100);
  assert.equal(scaleOf(100), ICON_SCALES.bar);
});

test("a share is kept within BAR's slider's range", () => {
  assert.equal(scaleOf(10), ICON_SCALES.min);
  assert.equal(scaleOf(1000), ICON_SCALES.max);
});

test("nothing kept is BAR's scale; a kept scale is read back", () => {
  const storage = memory();
  assert.equal(keptIconScale(storage), ICON_SCALES.bar);
  keepIconScale(1.5, storage);
  assert.equal(keptIconScale(storage), 1.5);
});

test("a kept scale out of range is BAR's", () => {
  const storage = memory();
  keepIconScale(9, storage);
  assert.equal(keptIconScale(storage), ICON_SCALES.bar);
});

test("the slider has BAR's 100 % as one of its steps and reaches both ends of BAR's range", () => {
  assert.equal((100 - SLIDER.min) % SLIDER.step, 0);
  assert.equal(scaleOf(SLIDER.min), ICON_SCALES.min);
  assert.equal(scaleOf(SLIDER.max), ICON_SCALES.max);
});
