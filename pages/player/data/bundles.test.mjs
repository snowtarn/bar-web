import assert from "node:assert/strict";
import { test } from "node:test";
import { BUNDLE_FORMAT, bundleListPath, bundlePath, parseBundleList } from "./bundles.mjs";

const MD5 = "0123456789abcdef0123456789abcdef";
const SHA = "ab".repeat(32);
const bundle = (members, size) => ({ sha256: SHA, size, members });
const listOf = (ahead, background = []) =>
  JSON.stringify({ format: BUNDLE_FORMAT, ahead, background });

test("a list and a bundle are found by hash", () => {
  assert.equal(bundleListPath(MD5), `bundles/${MD5}.json`);
  assert.equal(bundlePath(SHA), `bundles/${SHA}.pack`);
});

test("a list whose bundles add up is read", () => {
  const ahead = [
    bundle(
      [
        [MD5, 0, 3],
        [MD5, 3, 4],
      ],
      7,
    ),
  ];
  assert.deepEqual(parseBundleList(listOf(ahead)), { ahead, background: [] });
});

test("a bundle whose members leave a gap or overrun its size makes the list unread", () => {
  assert.equal(parseBundleList(listOf([bundle([[MD5, 1, 3]], 4)])), null);
  assert.equal(parseBundleList(listOf([bundle([[MD5, 0, 3]], 4)])), null);
  assert.equal(parseBundleList(listOf([bundle([[MD5, 0, 0]], 0)])), null);
});

test("another format or no JSON is no list", () => {
  assert.equal(
    parseBundleList(JSON.stringify({ format: "other", ahead: [], background: [] })),
    null,
  );
  assert.equal(parseBundleList("<html>not found</html>"), null);
});
