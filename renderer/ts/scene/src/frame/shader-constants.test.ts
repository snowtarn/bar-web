import assert from "node:assert/strict";
import { test } from "node:test";
import { SHADER_CONSTANTS } from "./shader-constants.ts";

test("every shader constant is a finite number with an upper-case name", () => {
  for (const [name, value] of Object.entries(SHADER_CONSTANTS)) {
    assert.match(name, /^[A-Z][A-Z0-9_]*$/);
    assert.ok(Number.isFinite(value), name);
  }
});
