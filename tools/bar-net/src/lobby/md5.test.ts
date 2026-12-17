import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { md5 } from "./md5.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const utf8 = (text: string) => new TextEncoder().encode(text);

test("RFC 1321's test suite", () => {
  assert.equal(hex(md5(utf8(""))), "d41d8cd98f00b204e9800998ecf8427e");
  assert.equal(hex(md5(utf8("abc"))), "900150983cd24fb0d6963f7d28e17f72");
  assert.equal(hex(md5(utf8("message digest"))), "f96b697d7cb7938d525a2f31aaf161d0");
});

test("the same as node:crypto for every length across the padding's edges, and for UTF-8", () => {
  for (let length = 0; length < 200; length++) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + length) & 255);
    assert.equal(
      hex(md5(bytes)),
      createHash("md5").update(bytes).digest("hex"),
      `length ${length}`,
    );
  }
  const text = "pässwörd ✓ 密码";
  assert.equal(hex(md5(utf8(text))), createHash("md5").update(text, "utf8").digest("hex"));
});
