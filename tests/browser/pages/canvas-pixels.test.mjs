import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasCssSize } from "./canvas-pixels.mjs";

const sizeAt = (query, pixelRatio) => canvasCssSize(new URLSearchParams(query), pixelRatio);

test("the same pixels at any zoom", () => {
  assert.deepEqual(sizeAt("pixels=3200x1800", 2), [1600, 900]);
  assert.deepEqual(sizeAt("pixels=3200x1800", 1.6), [2000, 1125]);
});

test("the page's own size when none is asked", () => {
  assert.equal(sizeAt("", 2), null);
});

test("a size that is none is an error", () => {
  assert.throws(() => sizeAt("pixels=wide", 2), /pixels: wide/);
});
