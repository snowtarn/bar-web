import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bcDecoder,
  decodeBc1,
  type RgbaImage,
  readDds,
} from "../../../../renderer/ts/assets/src/index.ts";
import { buildDds } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import { asBc1, encodeBc1 } from "./bc1.ts";

type Colour = [number, number, number];

function image(width: number, height: number, colourAt: (x: number, y: number) => Colour) {
  const texels = Array.from({ length: width * height }, (_, i) => [
    ...colourAt(i % width, Math.floor(i / width)),
    0, // an alpha that must not matter
  ]);
  return { width, height, data: Uint8Array.from(texels.flat()) };
}

/** The largest difference in a channel between the image and its blocks decoded; all are opaque. */
function worstError(original: RgbaImage): number {
  const { width, height } = original;
  const { data } = decodeBc1({ width, height, data: encodeBc1(original) });
  const errors = [...data].map((value, i) =>
    Math.abs(value - (i % 4 === 3 ? 255 : (original.data[i] as number))),
  );
  return Math.max(...errors);
}

const BGRA = { bits: 32, r: 0xff0000, g: 0xff00, b: 0xff, a: 0xff000000 };
const uncompressed = () =>
  buildDds({
    width: 8,
    height: 8,
    mips: 4,
    format: "",
    rgb: BGRA,
    dataBytes: (64 + 16 + 4 + 1) * 4,
  });

test("a flat normal, which no end colour is, comes back within a step of 8 bits", () => {
  assert.ok(worstError(image(4, 4, () => [127, 127, 255])) <= 1);
});

test("two colours of a block both come back, whichever is first", () => {
  const halves = (a: Colour, b: Colour) => image(4, 4, (x) => (x < 2 ? a : b));
  assert.equal(worstError(halves([255, 0, 0], [0, 0, 255])), 0);
  assert.equal(worstError(halves([0, 0, 255], [255, 0, 0])), 0);
});

test("a slope whose channels run against each other keeps its shape", () => {
  const slope = image(4, 4, (x) => [100 + 16 * x, 148 - 16 * x, 250]);
  assert.ok(worstError(slope) <= 5);
});

test("a level that is no whole block is filled up from its edge", () => {
  assert.equal(worstError(image(2, 1, () => [255, 0, 255])), 0);
  assert.equal(encodeBc1(image(5, 4, () => [0, 0, 0])).length, 16);
});

test("an uncompressed file becomes a BC1 file with the same levels", () => {
  const whole = uncompressed();
  const small = readDds(asBc1(whole) as Uint8Array);
  assert.equal(small.format, "bc1-rgba-unorm");
  assert.deepEqual([small.width, small.height, small.mipLevelCount], [8, 8, 4]);
});

test("the file's blue, green and red become red, green and blue", () => {
  const whole = uncompressed();
  for (let i = 128; i < whole.length; i += 4) whole.set([0, 0, 255, 9], i);
  const [level] = readDds(asBc1(whole) as Uint8Array).levels;
  const texel = bcDecoder("bc1-rgba-unorm")?.(level as NonNullable<typeof level>).data.slice(0, 4);
  assert.deepEqual([...(texel ?? [])], [255, 0, 0, 255]);
});

test("a file that is compressed already, or no whole blocks, is left alone", () => {
  assert.equal(asBc1(buildDds({ width: 4, height: 4, format: "DXT1", dataBytes: 8 })), null);
  const odd = { width: 2, height: 2, format: "", rgb: BGRA, dataBytes: 16 };
  assert.equal(asBc1(buildDds(odd)), null);
});
