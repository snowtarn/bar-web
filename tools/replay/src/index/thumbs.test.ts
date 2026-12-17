import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import { buildSmf } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import { mapSlug, mapThumb, mapThumbPath, minimapFile } from "./thumbs.ts";

test("a map's name as a file name", () => {
  assert.equal(mapSlug("Supreme Isthmus v2.1"), "supreme-isthmus-v2-1");
  assert.equal(mapSlug("  Isidis crack 1.1 "), "isidis-crack-1-1");
});

test("the minimap file is the SMF's nine BC1 levels", () => {
  const { bytes } = buildSmf(); // a generated map, not BAR's
  const levels = brotliDecompressSync(minimapFile(bytes));
  assert.equal(levels.length, 699_048);
});

// A generated map's SMF with its header's height changed (the sections read stay in bounds).
function withHeight(smf: Uint8Array, height: number): Uint8Array {
  const copy = smf.slice();
  new DataView(copy.buffer).setInt32(28, height, true);
  return copy;
}

// A JPEG's size, from its start of frame marker.
function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  for (let at = 2; at < bytes.length; at += 2 + view.getUint16(at + 2)) {
    if (bytes[at + 1] === 0xc0)
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
  }
  throw new Error("no start of frame");
}

test("the thumbnail is a JPEG of the minimap at the map's proportions", () => {
  const wide = mapThumb(withHeight(buildSmf({ size: 256 }).bytes, 128)); // twice as wide as high
  assert.deepEqual([...wide.subarray(0, 2)], [0xff, 0xd8]);
  assert.deepEqual(jpegSize(wide), { width: 768, height: 384 });
  assert.deepEqual(jpegSize(mapThumb(buildSmf().bytes)), { width: 432, height: 432 });
});

test("the thumbnail's name says what it is", () => {
  assert.equal(mapThumbPath("isle"), "thumbs/isle.jpg");
});
