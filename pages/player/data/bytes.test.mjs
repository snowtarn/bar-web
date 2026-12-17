import assert from "node:assert/strict";
import { test } from "node:test";
import { hex } from "./bytes.mjs";

test("bytes become lower-case hex, two digits each", () => {
  assert.equal(hex(new Uint8Array([0, 10, 255])), "000aff");
});
