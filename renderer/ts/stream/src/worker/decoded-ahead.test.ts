import assert from "node:assert/strict";
import { test } from "node:test";
import { decodedAheadBudget, MAX_BUFFERED_BYTES } from "./decoded-ahead.ts";

test("a phone holds the default of decoded frames ahead, a computer more", () => {
  assert.equal(decodedAheadBudget(true), MAX_BUFFERED_BYTES);
  assert.ok(decodedAheadBudget(false) > MAX_BUFFERED_BYTES);
});
