import assert from "node:assert/strict";
import { test } from "node:test";
import { rotate } from "./rotate.ts";

test("a vector is turned by the quaternion in the array", () => {
  const s = Math.SQRT1_2; // 90 degrees about y: +z becomes +x
  const out = new Float32Array(4);
  rotate(Float32Array.of(9, 0, s, 0, s), 1, Float32Array.of(0, 1, 4), out, 1);
  assert.deepEqual(
    [...out].map((v) => Math.round(v * 1e4) / 1e4),
    [0, 4, 1, 0],
  );
});
