import assert from "node:assert/strict";
import { test } from "node:test";
import { compareImages, TOLERANCE, withinTolerance } from "./compare.mjs";

// A frame as read back (BGRA, padded rows) and a golden (RGBA) of the same pixels.
function frame(pixels, bgra = true) {
  const bytesPerRow = pixels.length * 4 + 8;
  const bytes = new Uint8Array(bytesPerRow);
  for (const [i, [r, g, b]] of pixels.entries())
    bytes.set(bgra ? [b, g, r, 255] : [r, g, b, 255], i * 4);
  return { bytes, width: pixels.length, height: 1, bytesPerRow, bgra };
}

function golden(pixels) {
  return {
    data: Uint8Array.from(pixels.flatMap(([r, g, b]) => [r, g, b, 255])),
    width: pixels.length,
    height: 1,
  };
}

test("identical images do not differ, whatever the channel order", () => {
  const pixels = [
    [10, 20, 30],
    [200, 100, 0],
  ];
  assert.deepEqual(compareImages(frame(pixels), golden(pixels)), {
    meanDifference: 0,
    differingShare: 0,
  });
});

test("measures the mean difference and the share of clearly different pixels", () => {
  const result = compareImages(
    frame(
      [
        [0, 0, 0],
        [0, 0, 0],
      ],
      false,
    ),
    golden([
      [30, 0, 0],
      [3, 3, 3],
    ]),
  );
  assert.deepEqual(result, { meanDifference: 39 / 6, differingShare: 0.5 });
  assert.equal(withinTolerance(result), false);
});

test("a different size is a mismatch", () => {
  const result = compareImages(
    frame([[0, 0, 0]]),
    golden([
      [0, 0, 0],
      [0, 0, 0],
    ]),
  );
  assert.deepEqual(result.sizeMismatch, [1, 1, 2, 1]);
  assert.equal(withinTolerance(result), false);
});

test("a view may have a tighter tolerance of its own", () => {
  const comparison = { meanDifference: 0.1, differingShare: 0.001 };
  assert.equal(withinTolerance(comparison), true);
  assert.equal(withinTolerance(comparison, { ...TOLERANCE, differingShare: 0.0005 }), false);
});
