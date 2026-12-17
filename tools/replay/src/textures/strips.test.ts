import assert from "node:assert/strict";
import { test } from "node:test";
import { stripOf, stripRows } from "./strips.ts";

test("strips are whole block rows of about the asked pixels; the last takes the rest", () => {
  assert.deepEqual(stripRows(16, 40, 8, 256), [
    [0, 16],
    [16, 32],
    [32, 40],
  ]);
});

test("a strip is at least one block row, and a small image is one strip", () => {
  assert.deepEqual(stripRows(1024, 20, 4, 100), [
    [0, 4],
    [4, 8],
    [8, 12],
    [12, 16],
    [16, 20],
  ]);
  assert.deepEqual(stripRows(4, 4, 4, 1 << 20), [[0, 4]]);
});

test("a strip copies its rows", () => {
  const image = { width: 2, height: 3, data: Uint8Array.from({ length: 24 }, (_, i) => i) };
  const strip = stripOf(image, [1, 3]);
  assert.deepEqual(strip, {
    width: 2,
    height: 2,
    data: Uint8Array.from({ length: 16 }, (_, i) => i + 8),
  });
  assert.notEqual(strip.data.buffer, image.data.buffer);
});
