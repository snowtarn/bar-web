import assert from "node:assert/strict";
import { test } from "node:test";
import { crop, padTo, psnr } from "./images.ts";

const grey = (width: number, height: number, values: number[]) => ({
  width,
  height,
  data: Uint8Array.from(values.flatMap((v) => [v, v, v, 255])),
});

test("padding repeats the last column and row; cropping takes it off again", () => {
  const image = grey(2, 1, [10, 20]);
  const padded = padTo(image, 4);
  assert.deepEqual([padded.width, padded.height], [4, 4]);
  assert.deepEqual(
    [...padded.data.filter((_, i) => i % 4 === 0)],
    [10, 20, 20, 20, 10, 20, 20, 20, 10, 20, 20, 20, 10, 20, 20, 20],
  );
  assert.deepEqual(crop(padded, 2, 1), image);
});

test("an image that fits is not copied", () => {
  const image = grey(4, 4, new Array(16).fill(1));
  assert.equal(padTo(image, 4), image);
});

test("psnr per channel: 99 where equal, 20*log10(255/rmse) elsewhere", () => {
  const a = grey(2, 1, [0, 0]);
  const b = grey(2, 1, [0, 51]); // mse 1300.5 in r, g, b
  assert.deepEqual(psnr(a, b), [16.99, 16.99, 16.99, 99]);
});
