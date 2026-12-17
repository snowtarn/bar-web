import assert from "node:assert/strict";
import { test } from "node:test";
import { PIECES_PER_ROW, paletteRows, rowsOf, TEXELS_PER_PIECE } from "./palette-layout.ts";

test("a piece is four RGBA texels", () => {
  assert.equal(TEXELS_PER_PIECE, 4);
  assert.equal(PIECES_PER_ROW, 256);
});

test("rows needed for a palette", () => {
  assert.equal(paletteRows(0), 1);
  assert.equal(paletteRows(256), 1);
  assert.equal(paletteRows(257), 2);
});

test("rows holding a range of pieces", () => {
  assert.deepEqual(rowsOf(0, 1), [0, 1]);
  assert.deepEqual(rowsOf(255, 2), [0, 2]);
  assert.deepEqual(rowsOf(512, 256), [2, 1]);
});
