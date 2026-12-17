import assert from "node:assert/strict";
import { test } from "node:test";
import { flipRows, halve, mipChain } from "./rgba.ts";

function grey(width: number, height: number, values: number[]) {
  return { width, height, data: Uint8Array.from(values.flatMap((v) => [v, v, v, 255])) };
}

test("flipRows puts the last row first", () => {
  assert.deepEqual(
    [...flipRows(grey(1, 3, [1, 2, 3])).data].filter((_, i) => i % 4 === 0),
    [3, 2, 1],
  );
});

test("halve averages 2x2 pixels", () => {
  const half = halve(grey(2, 2, [0, 10, 20, 30]));
  assert.deepEqual([half.width, half.height, half.data[0]], [1, 1, 15]);
});

test("halve repeats the last column of an odd width", () => {
  const half = halve(grey(3, 1, [0, 10, 40]));
  assert.deepEqual([half.width, half.data[0]], [1, 5]);
});

test("mipChain goes down to 1x1 with upload strides", () => {
  const levels = mipChain(grey(4, 2, [0, 0, 0, 0, 0, 0, 0, 0]));
  assert.deepEqual(
    levels.map((l) => [l.width, l.height, l.bytesPerRow]),
    [
      [4, 2, 16],
      [2, 1, 8],
      [1, 1, 4],
    ],
  );
});
