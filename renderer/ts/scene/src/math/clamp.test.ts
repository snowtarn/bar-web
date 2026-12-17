import assert from "node:assert/strict";
import { test } from "node:test";
import { clamp } from "./clamp.ts";

test("a value inside the range is kept", () => {
  assert.equal(clamp(0.5, 0, 1), 0.5);
});

test("a value outside the range is moved to its nearer end", () => {
  assert.equal(clamp(-2, 0, 1), 0);
  assert.equal(clamp(3, 0, 1), 1);
});
