import assert from "node:assert/strict";
import { test } from "node:test";
import { readAstcFile, readPvrBlocks, writeAstcFile } from "./block-files.ts";

test("an .astc file reads back as written", () => {
  const file = {
    blockX: 8,
    blockY: 8,
    width: 20,
    height: 9,
    blocks: new Uint8Array(6 * 16).fill(7),
  };
  assert.deepEqual(readAstcFile(writeAstcFile(file)), file);
});

test("an .astc file whose blocks do not fit its size is refused", () => {
  const bytes = writeAstcFile({
    blockX: 4,
    blockY: 4,
    width: 8,
    height: 8,
    blocks: new Uint8Array(64),
  });
  assert.throws(() => readAstcFile(bytes.subarray(0, bytes.length - 16)));
});

test("a PVR file's blocks follow its header and metadata", () => {
  const bytes = new Uint8Array(52 + 3 + 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x03525650, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, 3, true);
  bytes.fill(9, 55);
  assert.deepEqual([...readPvrBlocks(bytes)], [9, 9, 9, 9, 9, 9, 9, 9]);
});
