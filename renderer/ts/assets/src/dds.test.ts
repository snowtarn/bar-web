import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ddsBytesUpTo, readDds } from "./dds.ts";
import { AssetError } from "./errors.ts";
import { buildDds, type DdsSpec } from "./testing/fixtures.ts";
import { rejectsEveryPrefix, survivesCorruptedBytes } from "./testing/robustness.ts";

// 16x16 DXT5 with 5 mips: 16 + 16 + 16 + 16 + 16 bytes per level for 4x4, 2x2, 1x1 blocks
// is 256 + 64 + 16 + 16 + 16 bytes.
const DXT5_16: DdsSpec = { width: 16, height: 16, mips: 5, format: "DXT5", dataBytes: 368 };

describe("readDds", () => {
  it("reads size, format and mip count", () => {
    const texture = readDds(buildDds(DXT5_16));
    assert.deepEqual(
      [texture.format, texture.width, texture.height, texture.mipLevelCount, texture.faceCount],
      ["bc3-rgba-unorm", 16, 16, 5, 1],
    );
  });

  it("lays mip levels out one after the other, smallest at least one block", () => {
    const texture = readDds(buildDds(DXT5_16));
    assert.deepEqual(
      texture.levels.map((l) => [l.width, l.height, l.offset - 128, l.byteLength]),
      [
        [16, 16, 0, 256],
        [8, 8, 256, 64],
        [4, 4, 320, 16],
        [2, 2, 336, 16],
        [1, 1, 352, 16],
      ],
    );
    assert.equal(texture.dataBytes, 368);
  });

  it("gives upload strides and a view of the bytes of each level", () => {
    const level = readDds(buildDds(DXT5_16)).levels[1];
    assert.deepEqual([level?.bytesPerRow, level?.rowsPerImage], [32, 2]);
    assert.deepEqual([...(level?.data.subarray(0, 3) ?? [])], [256 % 251, 257 % 251, 258 % 251]);
  });

  it("names BC1 and BC2 from their fourCC", () => {
    const formats = ["DXT1", "DXT3"].map(
      (format) => readDds(buildDds({ width: 4, height: 4, format, dataBytes: 16 })).format,
    );
    assert.deepEqual(formats, ["bc1-rgba-unorm", "bc2-rgba-unorm"]);
  });

  it("rounds sizes that are not a multiple of four up to whole blocks", () => {
    const texture = readDds(buildDds({ width: 5, height: 3, format: "DXT1", dataBytes: 16 }));
    assert.deepEqual([texture.levels[0]?.bytesPerRow, texture.levels[0]?.rowsPerImage], [16, 1]);
  });

  it("reads a single level when the file has no mip count", () => {
    const texture = readDds(buildDds({ width: 8, height: 8, format: "DXT1", dataBytes: 32 }));
    assert.equal(texture.mipLevelCount, 1);
  });

  it("recognises uncompressed BGRA and RGBA by their masks", () => {
    const bgra = { bits: 32, r: 0xff0000, g: 0xff00, b: 0xff, a: 0xff000000 };
    const rgba = { bits: 32, r: 0xff, g: 0xff00, b: 0xff0000, a: 0xff000000 };
    const read = (rgb: DdsSpec["rgb"]) =>
      readDds(buildDds({ width: 2, height: 2, format: "RGB", rgb, dataBytes: 16 })).format;
    assert.deepEqual([read(bgra), read(rgba)], ["bgra8unorm", "rgba8unorm"]);
  });

  it("recognises 24 bit BGR, which no GPU format matches", () => {
    const bgr = { bits: 24, r: 0xff0000, g: 0xff00, b: 0xff, a: 0 };
    const spec = { width: 1, height: 1, format: "RGB", rgb: bgr, dataBytes: 3 };
    assert.equal(readDds(buildDds(spec)).format, "bgr8");
  });

  it("reads the format from a DX10 header", () => {
    const spec = { width: 4, height: 4, format: "DX10", dxgi: 98, dataBytes: 16 };
    const texture = readDds(buildDds(spec));
    assert.equal(texture.format, "bc7-rgba-unorm");
    assert.equal(texture.levels[0]?.offset, 148);
  });

  it("reads the six faces of a cube map, each with its own mip chain", () => {
    const spec = { width: 4, height: 4, mips: 3, format: "DXT1", cube: true, dataBytes: 6 * 24 };
    const texture = readDds(buildDds(spec));
    assert.equal(texture.faceCount, 6);
    assert.deepEqual(
      texture.levels.slice(0, 4).map((l) => [l.face, l.mip, l.offset - 128]),
      [
        [0, 0, 0],
        [0, 1, 8],
        [0, 2, 16],
        [1, 0, 24],
      ],
    );
  });

  it("rejects unknown fourCC and DX10 formats", () => {
    const unknown = buildDds({ width: 4, height: 4, format: "ABCD", dataBytes: 16 });
    const dx10 = buildDds({ width: 4, height: 4, format: "DX10", dxgi: 1, dataBytes: 16 });
    assert.throws(() => readDds(unknown), /unsupported/);
    assert.throws(() => readDds(dx10), /unsupported/);
  });

  it("rejects too many mip levels, zero size and a bad magic", () => {
    assert.throws(() => readDds(buildDds({ ...DXT5_16, mips: 6 })), /too many/);
    assert.throws(() => readDds(buildDds({ ...DXT5_16, width: 0 })), AssetError);
    const bytes = buildDds(DXT5_16);
    bytes[0] = 0;
    assert.throws(() => readDds(bytes), /not a DDS/);
  });

  it("rejects pixel data that is cut short", () => {
    const bytes = buildDds(DXT5_16);
    assert.throws(() => readDds(bytes.subarray(0, bytes.length - 1)), /outside the file/);
  });

  it("rejects every truncation, and survives corrupted header bytes", () => {
    const bytes = buildDds({ ...DXT5_16, dataBytes: 368 });
    rejectsEveryPrefix(readDds, bytes);
    survivesCorruptedBytes(readDds, bytes, 128);
  });
});

describe("ddsBytesUpTo", () => {
  // A 64 x 64 DXT5 texture with all its levels: 4096 + 1024 + 256 + 64 + 16 + 16 + 16 bytes.
  const full = buildDds({ width: 64, height: 64, mips: 7, format: "DXT5", dataBytes: 5488 });

  it("keeps the levels no larger than the size, as they were", () => {
    const small = readDds(ddsBytesUpTo(full, 16));
    const levels = readDds(full).levels.slice(2);
    assert.deepEqual([small.width, small.height, small.mipLevelCount], [16, 16, 5]);
    assert.deepEqual(
      small.levels.map((l) => [...l.data]),
      levels.map((l) => [...l.data]),
    );
  });

  it("keeps every level when the texture is no larger than the size", () => {
    const same = ddsBytesUpTo(full, 64);
    assert.equal(same.length, full.length);
    assert.deepEqual(same.subarray(128), full.subarray(128));
  });
});
