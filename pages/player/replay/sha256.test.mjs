import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createSha256 } from "./sha256.mjs";

const bytesOf = (length) => Uint8Array.from({ length }, (_, i) => (i * 31) % 251);
const expected = (bytes) => createHash("sha256").update(bytes).digest("hex");

function digestOf(pieces) {
  const hash = createSha256();
  for (const piece of pieces) hash.update(piece);
  return hash.digest();
}

test("the digest is Node's for every length around a block", () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000])
    assert.equal(digestOf([bytesOf(length)]), expected(bytesOf(length)), `${length} bytes`);
});

test("the digest does not depend on the pieces", () => {
  const bytes = bytesOf(1000);
  const pieces = [bytes.subarray(0, 3), bytes.subarray(3, 130), bytes.subarray(130)];
  assert.equal(digestOf(pieces), expected(bytes));
});
