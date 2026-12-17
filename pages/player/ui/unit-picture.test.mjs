import assert from "node:assert/strict";
import { test } from "node:test";
import { levelRgba, pictureLevel } from "./unit-picture.mjs";

const level = (width, data = new Uint8Array(width * width * 4)) => ({
  face: 0,
  width,
  height: width,
  data,
});
const noBc = () => null;

test("BAR's uncompressed BGRA picture comes out as RGBA", () => {
  const bgra = level(1, Uint8Array.of(10, 20, 30, 255));
  assert.deepEqual([...levelRgba("bgra8unorm", bgra, noBc).data], [30, 20, 10, 255]);
  assert.deepEqual([...levelRgba("rgba8unorm", bgra, noBc).data], [10, 20, 30, 255]);
});

test("a compressed picture goes to its decoder; an unknown format gives nothing", () => {
  const decoded = { width: 1, height: 1, data: Uint8Array.of(1, 2, 3, 4) };
  assert.deepEqual(
    [...levelRgba("bc3-rgba-unorm", level(4), () => () => decoded).data],
    [1, 2, 3, 4],
  );
  assert.equal(levelRgba("r16float", level(4), noBc), null);
});

test("the smallest mip level at least as wide as asked is drawn", () => {
  const dds = { levels: [level(256), level(128), level(64), level(32)] };
  assert.equal(pictureLevel(dds, 96).width, 128);
  assert.equal(pictureLevel(dds, 512).width, 256);
});
