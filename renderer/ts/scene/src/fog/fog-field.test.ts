import assert from "node:assert/strict";
import { test } from "node:test";
import { fogFieldSize } from "./fog-field.ts";

test("the fog's field has two texels per cell along each side, at least one cell", () => {
  assert.deepEqual(fogFieldSize(96, 64), [192, 128]);
  assert.deepEqual(fogFieldSize(0, 0), [2, 2]);
});
