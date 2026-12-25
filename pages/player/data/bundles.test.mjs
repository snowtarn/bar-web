import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUNDLE_FORMAT,
  bundleListPath,
  bundlePath,
  PACK_GROUPS,
  PACKS_FORMAT,
  packListPath,
  packPath,
  parseBundleList,
  parsePackList,
} from "./bundles.mjs";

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

const packs = (pack) => ({
  ...Object.fromEntries(PACK_GROUPS.map((group) => [group, []])),
  code: [pack],
});
const packList = (pack) => JSON.stringify({ format: PACKS_FORMAT, ...packs(pack) });

test("a pack list and a pack are found by hash", () => {
  assert.equal(packListPath(MD5), `packs/${MD5}.json`);
  assert.equal(packPath(SHA), `packs/${SHA}.pack.br`);
});

test("a pack list is read when each pack says its size packed and unpacked", () => {
  const pack = { ...bundle([[MD5, 0, 7]], 7), packed: 3 };
  assert.deepEqual(parsePackList(packList(pack)), { ...packs(pack), smaller: {} });
  assert.equal(parsePackList(packList({ ...pack, packed: undefined })), null);
  assert.equal(parsePackList(packList({ ...pack, size: 8 })), null);
});

test("a pack list names the smaller copies of the page's textures", () => {
  const smaller = { [MD5]: { md5: "1".repeat(32), crc32: 1, size: 2 } };
  const list = { format: PACKS_FORMAT, ...packs({}), code: [], smaller };
  assert.deepEqual(parsePackList(JSON.stringify(list)).smaller, smaller);
});

test("a list of bundles is no pack list", () => {
  assert.equal(parsePackList(listOf([])), null);
});
