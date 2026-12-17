import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALWAYS_SHOWN,
  boxOf,
  fieldText,
  shownFields,
  smoothed,
  textPixels,
} from "./reclaim-model.mjs";

const fields = [{ value: ALWAYS_SHOWN }, { value: 50 }];

test("without a reclaimer selected only the large fields show", () => {
  assert.deepEqual(shownFields(fields, { builderSelected: false, forced: false }), [fields[0]]);
});

test("a selected reclaimer, or the key held, shows every field", () => {
  assert.equal(shownFields(fields, { builderSelected: true, forced: false }).length, 2);
  assert.equal(shownFields(fields, { builderSelected: false, forced: true }).length, 2);
});

test("values are written as BAR's widget writes them", () => {
  assert.deepEqual([949.6, 1234, 27211, 1.5e6].map(fieldText), ["950", "1.2K", "27.2K", "1.5M"]);
});

test("the label grows with the field and stays readable", () => {
  assert.equal(textPixels(10), 11);
  assert.equal(textPixels(100), 22);
  assert.equal(textPixels(5000), 34);
  assert.equal(textPixels(100, 0.5), 11);
});

test("a polygon's box", () => {
  assert.deepEqual(
    boxOf([
      [1, 5],
      [4, 2],
      [3, 9],
    ]),
    { x0: 1, y0: 2, x1: 4, y1: 9 },
  );
});

test("smoothing cuts each corner of a square into two points, keeping the outline inside it", () => {
  const square = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ];
  const once = smoothed(square, 1);
  assert.equal(once.length, 8);
  assert.deepEqual(once[0], [1, 0]);
  const twice = smoothed(square, 2);
  assert.equal(twice.length, 16);
  assert.ok(twice.every(([x, y]) => x >= 0 && x <= 4 && y >= 0 && y <= 4));
});
