import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ICON_SCALES,
  keepIconScale,
  keptIconScale,
  PERCENTS,
  percentOf,
  scaleOf,
  stepOf,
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

test("the slider reaches both ends of BAR's range, with 100 % as a step", () => {
  assert.ok(PERCENTS.includes(100));
  assert.equal(scaleOf(PERCENTS[1]), ICON_SCALES.min);
  assert.equal(scaleOf(PERCENTS.at(-1)), ICON_SCALES.max);
});

test("the slider's lowest step is off, right below BAR's smallest", () => {
  assert.equal(PERCENTS[0], 0);
  assert.equal(scaleOf(0), 0);
  assert.equal(stepOf(0), 0);
  assert.equal(stepOf(ICON_SCALES.min), 1);
});

test("a scale is shown at its nearest step", () => {
  assert.equal(PERCENTS[stepOf(ICON_SCALES.bar)], 100);
  assert.equal(PERCENTS[stepOf(ICON_SCALES.max)], 265);
});

test("icons off is kept", () => {
  const storage = memory();
  keepIconScale(0, storage);
  assert.equal(keptIconScale(storage), 0);
});
