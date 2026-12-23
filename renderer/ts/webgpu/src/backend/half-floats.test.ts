import assert from "node:assert/strict";
import { test } from "node:test";
import { halfFloat } from "./half-floats.ts";

const read = (value: number) => {
  const view = new DataView(new ArrayBuffer(2));
  view.setUint16(0, halfFloat(value));
  return view.getFloat16(0);
};

test("numbers a half float holds come back as they were", () => {
  for (const value of [0, 1, -1, 0.5, 100.25, -1023.5, 2048, 65504])
    assert.equal(read(value), value);
});

test("others come back within a part in a thousand", () => {
  for (const value of [0.1, 333.33, -777.7, 1234.5])
    assert.ok(Math.abs(read(value) / value - 1) < 0.001);
});

test("what is too large becomes the largest, what is too small becomes nothing", () => {
  assert.equal(read(1e6), 65504);
  assert.equal(read(-1e6), -65504);
  assert.equal(read(1e-7), 0);
});
