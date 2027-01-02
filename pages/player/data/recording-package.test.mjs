import assert from "node:assert/strict";
import { test } from "node:test";
import { checksumsUpTo, packageParts, readHead } from "./recording-package.mjs";

const bytes = (text) => new TextEncoder().encode(text);
const packed = (files) => Buffer.concat(packageParts(Object.entries(files)));

test("a package has its files sorted by path, whatever order they came in", () => {
  const one = packed({ "b.bin": bytes("bb"), "a.json": bytes("{}") });
  assert.equal(one.toString(), 'BARREC1\n[["a.json",2],["b.bin",2]]\n{}bb');
  assert.deepEqual(one, packed({ "a.json": bytes("{}"), "b.bin": bytes("bb") }));
});

test("its head says where each file is", () => {
  const all = packed({ "b.bin": bytes("bbb"), "a.json": bytes("{}") });
  const texts = readHead(all).map(({ path, at, size }) => [
    path,
    all.subarray(at, at + size).toString(),
  ]);
  assert.deepEqual(texts, [
    ["a.json", "{}"],
    ["b.bin", "bbb"],
  ]);
});

for (const [name, text] of [
  ["something else", "GIF89a\n[]\n"],
  ["no end of the list", 'BARREC1\n[["a",1]'],
  ["a size that is none", 'BARREC1\n[["a",-1]]\n'],
  ["a file named twice", 'BARREC1\n[["a",1],["a",1]]\n'],
  ["files out of order", 'BARREC1\n[["b",1],["a",1]]\n'],
])
  test(`${name} is no package`, () => assert.throws(() => readHead(bytes(text))));

test("the checksums end at the recording's last frame", () => {
  assert.equal(checksumsUpTo("0 aa\n1 bb\n2 cc\n", 1), "0 aa\n1 bb\n");
});
