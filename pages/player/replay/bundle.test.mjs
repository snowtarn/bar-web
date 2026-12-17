import assert from "node:assert/strict";
import { test } from "node:test";
import { bundleBlobs, placeRead } from "./bundle.mjs";

const file = (text, name) => new File([text], name, { lastModified: 1234 });
const blobs = [
  { name: "a", data: file("AAA", "a") },
  { name: "b", data: file("BBBBB", "b") },
];

test("each file keeps its bytes, name and modification time", async () => {
  const bundle = bundleBlobs(blobs);
  assert.deepEqual(await Promise.all(bundle.blobs.map((b) => b.data.text())), ["AAA", "BBBBB"]);
  assert.deepEqual(
    bundle.blobs.map((b) => [b.name, b.data.lastModified]),
    [
      ["a", 1234],
      ["b", 1234],
    ],
  );
});

test("the one Blob holds the files one after the other", async () => {
  const bundle = bundleBlobs(blobs);
  assert.equal(bundle.size, 8);
  assert.equal(await bundle.blob.text(), "AAABBBBB");
});

test("a read of a file is placed inside the Blob and stops at the file's end", async () => {
  const bundle = bundleBlobs(blobs);
  const [, b] = bundle.blobs;
  assert.deepEqual(placeRead(bundle, b.data, 1, 3), { position: 4, length: 3 });
  assert.deepEqual(placeRead(bundle, b.data, 3, 10), { position: 6, length: 2 });
  assert.deepEqual(placeRead(bundle, b.data, 9, 2), { position: 12, length: 0 });
  assert.equal(placeRead(bundle, file("x", "x"), 0, 1), null);
});
