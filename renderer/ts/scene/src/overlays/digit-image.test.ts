import assert from "node:assert/strict";
import { test } from "node:test";
import { digitImage } from "./digit-image.ts";

test("a digit is white pixels with a dark rim, clear further out", () => {
  const { width, height, data } = digitImage(1);
  const letters = Array.from({ length: width * height }, (_, i) => {
    if (data[i * 4 + 3] === 0) return ".";
    return data[i * 4] === 255 ? "#" : "o";
  });
  const rows = Array.from({ length: height }, (_, y) =>
    letters.slice(y * width, (y + 1) * width).join(""),
  );
  assert.deepEqual(rows, [".ooo.", "oo#o.", "o##o.", "oo#o.", "oo#oo", "o###o", "ooooo"]);
});
