import assert from "node:assert/strict";
import { test } from "node:test";
import { put } from "./put.ts";

test("four values are written from the offset on, the rest is left alone", () => {
  const out = new Float32Array(6);
  put(out, 1, 1, 2, 3, 4);
  assert.deepEqual([...out], [0, 1, 2, 3, 4, 0]);
});
