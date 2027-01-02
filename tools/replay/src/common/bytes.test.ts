import assert from "node:assert/strict";
import { test } from "node:test";
import { joined, sameBytes } from "./bytes.ts";

const bytes = (...values: number[]) => Uint8Array.from(values);

test("arrays are the same when every byte is", () => {
  assert.equal(sameBytes(bytes(1, 2), bytes(1, 2)), true);
  assert.equal(sameBytes(bytes(1, 2), bytes(1, 3)), false);
  assert.equal(sameBytes(bytes(1, 2), bytes(1, 2, 3)), false);
});

test("arrays are joined in their order", () => {
  assert.deepEqual(joined([bytes(1), bytes(), bytes(2, 3)]), bytes(1, 2, 3));
  assert.deepEqual(joined([]), bytes());
});
