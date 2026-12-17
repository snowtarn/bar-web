import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { crc32 as crc32Of, gzipSync } from "node:zlib";
import { problemWith } from "./verify-file.mjs";

const content = Buffer.from("some content of a pool file ".repeat(100));
const md5 = createHash("md5").update(content).digest("hex");
const blob = (bytes) => new Blob([bytes]);
const gz = gzipSync(content);

test("a complete pool file passes", async () => {
  assert.equal(await problemWith(blob(gz), { md5 }, gz.length, { full: true }), null);
});

test("a file of another size than written or listed is a problem", async () => {
  assert.match(await problemWith(blob(gz), {}, gz.length + 1), /stored \d+ bytes but wrote/);
  assert.match(await problemWith(blob(gz), { size: 7 }, gz.length), /expected 7/);
});

test("an empty file is a problem", async () => {
  assert.equal(await problemWith(blob(""), {}, 0), "the file is empty");
});

test("a truncated or altered pool file fails its hash when checked in full", async () => {
  const cut = gz.subarray(0, gz.length - 20);
  assert.match(
    await problemWith(blob(cut), { md5 }, cut.length, { full: true }),
    /unreadable|content hash|package says/,
  );
  const other = gzipSync(Buffer.from("other"));
  assert.match(
    await problemWith(blob(other), { md5 }, other.length, { full: true }),
    /content hash .* expected/,
  );
});

test("the end of a pool file is checked against the package's size and CRC-32", async () => {
  const entry = { md5, unpackedSize: content.length, crc32: crc32Of(content) };
  assert.equal(await problemWith(blob(gz), entry, gz.length), null);
  const cut = gz.subarray(0, gz.length - 3);
  assert.match(await problemWith(blob(cut), entry, cut.length), /package says/);
  const other = gzipSync(Buffer.from("other"));
  assert.match(
    await problemWith(blob(other), entry, other.length),
    /content has 5 bytes, the package says/,
  );
  const wrongCrc = { ...entry, crc32: 1 };
  assert.match(await problemWith(blob(gz), wrongCrc, gz.length), /CRC-32/);
});

test("without `full` the content is not read", async () => {
  const other = gzipSync(Buffer.from("other"));
  assert.equal(await problemWith(blob(other), { md5 }, other.length), null);
});
