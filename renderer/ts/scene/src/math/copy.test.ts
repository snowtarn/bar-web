import assert from "node:assert/strict";
import { test } from "node:test";
import { copyFew } from "./copy.ts";

test("a few numbers are copied from one place to another, the rest is left alone", () => {
  const to = new Float32Array(5);
  copyFew(Float32Array.of(1, 2, 3, 4), 1, to, 2, 2);
  assert.deepEqual([...to], [0, 0, 2, 3, 0]);
});
