import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createMd5 } from "./md5.mjs";

const text = (s) => new TextEncoder().encode(s);

function md5Hex(bytes) {
  const hash = createMd5();
  hash.update(bytes);
  return hash.digest();
}

test("md5 matches the RFC 1321 test vectors", () => {
  assert.equal(md5Hex(text("")), "d41d8cd98f00b204e9800998ecf8427e");
  assert.equal(md5Hex(text("abc")), "900150983cd24fb0d6963f7d28e17f72");
  assert.equal(
    md5Hex(
      text("12345678901234567890123456789012345678901234567890123456789012345678901234567890"),
    ),
    "57edf4a22be3c955ac49da2e2107b67a",
  );
});

test("md5 of data in pieces equals md5 of the whole, at every padding boundary", () => {
  for (const size of [55, 56, 63, 64, 65, 119, 120, 1000]) {
    const data = Uint8Array.from({ length: size }, (_, i) => (i * 7) & 255);
    const hash = createMd5();
    hash.update(data.subarray(0, 10));
    hash.update(data.subarray(10, 70));
    hash.update(data.subarray(70));
    assert.equal(hash.digest(), createHash("md5").update(data).digest("hex"), `size ${size}`);
  }
});
