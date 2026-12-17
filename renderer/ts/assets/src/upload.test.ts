import assert from "node:assert/strict";
import { test } from "node:test";
import { readDds } from "./dds.ts";
import { AssetError } from "./errors.ts";
import { buffersMadeBy } from "./testing/buffers.ts";
import { buildDds, buildTga } from "./testing/fixtures.ts";
import { readTga } from "./tga.ts";
import { ddsForUpload, imageForUpload, tgaForUpload } from "./upload.ts";

// 16x16 BC3 with all five levels.
const BC3 = readDds(buildDds({ width: 16, height: 16, mips: 5, format: "DXT5", dataBytes: 368 }));
const WITH_BC = { bc: true, maxDecodedSize: 1024 };
const WITHOUT_BC = { bc: false, maxDecodedSize: 8 };

test("with BC, a DDS is uploaded as stored", () => {
  const texture = ddsForUpload(BC3, WITH_BC);
  assert.equal(texture.format, "bc3-rgba-unorm");
  assert.equal(texture.levels, BC3.levels);
});

test("without BC, it is decoded to RGBA8, dropping the levels above the size limit", () => {
  const texture = ddsForUpload(BC3, WITHOUT_BC);
  assert.equal(texture.format, "rgba8unorm");
  assert.deepEqual(
    texture.levels.map((l) => [l.width, l.bytesPerRow]),
    [
      [8, 32],
      [4, 16],
      [2, 8],
      [1, 4],
    ],
  );
});

test("a BC texture that is not whole blocks is decoded even with BC", () => {
  const odd = readDds(buildDds({ width: 6, height: 4, format: "DXT1", dataBytes: 16 }));
  assert.equal(ddsForUpload(odd, WITH_BC).format, "rgba8unorm");
});

test("uncompressed BGRA is uploaded as stored, 24-bit is refused", () => {
  const bgra = { bits: 32, r: 0xff0000, g: 0xff00, b: 0xff, a: 0xff000000 };
  const bgr = { bits: 24, r: 0xff0000, g: 0xff00, b: 0xff, a: 0 };
  const file = (rgb: typeof bgra) =>
    readDds(buildDds({ width: 1, height: 1, format: "", rgb, dataBytes: 4 }));
  assert.equal(ddsForUpload(file(bgra), WITHOUT_BC).format, "bgra8unorm");
  assert.throws(() => ddsForUpload(file(bgr), WITHOUT_BC), AssetError);
});

test("an image is flipped to the DDS row order and gets its mips", () => {
  const image = { width: 1, height: 2, data: Uint8Array.of(1, 1, 1, 255, 2, 2, 2, 255) };
  const texture = imageForUpload(image);
  assert.deepEqual([texture.levels.length, texture.levels[0]?.data[0]], [2, 2]);
});

// A 64 x 64 grey TGA with a gradient, in the file's default order (bottom row first).
const GREY = buildTga({
  width: 64,
  height: 64,
  type: 3,
  bits: 8,
  data: Array.from({ length: 64 * 64 }, (_, i) => (i * 7) & 255),
});

test("a TGA for upload is the image for upload of the TGA, made in fewer arrays", () => {
  assert.deepEqual(tgaForUpload(GREY), imageForUpload(readTga(GREY)));
  const before = buffersMadeBy(() => imageForUpload(readTga(GREY)));
  const after = buffersMadeBy(() => tgaForUpload(GREY));
  const level = 64 * 64 * 4;
  assert.ok(after <= level * (1 + 1 / 3) + 1024, `${after} bytes`); // the pixels and their mips
  assert.ok(before > after * 1.5, `${before} bytes before, ${after} after`);
});
