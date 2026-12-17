import assert from "node:assert/strict";
import { test } from "node:test";
import { fitIn, resample } from "./resample.ts";

test("the size that fits keeps the proportions", () => {
  const box = { width: 768, height: 432 };
  assert.deepEqual(fitIn(1024, 1024, box), { width: 432, height: 432 });
  assert.deepEqual(fitIn(768, 384, box), { width: 768, height: 384 });
  assert.deepEqual(fitIn(768, 1280, box), { width: 259, height: 432 });
});

test("resampling averages the pixels a target pixel covers", () => {
  const image = {
    width: 2,
    height: 1,
    data: Uint8Array.of(0, 0, 0, 255, 100, 200, 50, 255),
  };
  assert.deepEqual([...resample(image, 1, 1)], [50, 100, 25]);
});

test("resampling up repeats the pixels", () => {
  const image = { width: 1, height: 1, data: Uint8Array.of(7, 8, 9, 255) };
  assert.deepEqual([...resample(image, 2, 1)], [7, 8, 9, 7, 8, 9]);
});
