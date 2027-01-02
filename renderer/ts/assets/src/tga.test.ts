import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AssetError } from "./errors.ts";
import { flipRows } from "./rgba.ts";
import { buffersMadeBy } from "./testing/buffers.ts";
import { buildTga, type TgaSpec } from "./testing/fixtures.ts";
import { rejectsEveryPrefix, survivesCorruptedBytes } from "./testing/robustness.ts";
import { readTga } from "./tga.ts";

const TOP_TO_BOTTOM = 0x20;

// Two pixels in a row, stored as BGRA: red, then half-transparent blue.
const RED_BLUE: TgaSpec = {
  width: 2,
  height: 1,
  type: 2,
  bits: 32,
  descriptor: TOP_TO_BOTTOM,
  data: [0, 0, 255, 255, 255, 0, 0, 128],
};

describe("readTga", () => {
  it("turns BGRA into RGBA", () => {
    const image = readTga(buildTga(RED_BLUE));
    assert.deepEqual(
      [image.width, image.height, ...image.data],
      [2, 1, 255, 0, 0, 255, 0, 0, 255, 128],
    );
  });

  it("gives 24-bit pixels full alpha", () => {
    const image = readTga(buildTga({ ...RED_BLUE, bits: 24, data: [0, 0, 255, 255, 0, 0] }));
    assert.deepEqual([...image.data], [255, 0, 0, 255, 0, 0, 255, 255]);
  });

  it("puts the top row first when the file stores the bottom row first", () => {
    const image = readTga(buildTga({ width: 1, height: 2, type: 3, bits: 8, data: [10, 20] }));
    assert.deepEqual([image.data[0], image.data[4]], [20, 10]);
  });

  it("mirrors rows stored right to left", () => {
    const image = readTga(buildTga({ ...RED_BLUE, descriptor: TOP_TO_BOTTOM | 0x10 }));
    assert.deepEqual([...image.data.subarray(0, 4)], [0, 0, 255, 128]);
  });

  it("turns a bottom-left image with the right edge first around both ways", () => {
    const image = readTga(
      buildTga({ width: 2, height: 2, type: 3, bits: 8, descriptor: 0x10, data: [1, 2, 3, 4] }),
    );
    const greys = [0, 1, 2, 3].map((p) => image.data[p * 4]);
    assert.deepEqual(greys, [4, 3, 2, 1]); // stored: bottom row 1 2, top row 3 4; right edge first
  });

  it("unpacks run-length packets: a repeated pixel, then raw ones", () => {
    const data = [0x81, 1, 2, 3, 0x01, 4, 5, 6, 7, 8, 9];
    const image = readTga(
      buildTga({ width: 4, height: 1, type: 10, bits: 24, descriptor: TOP_TO_BOTTOM, data }),
    );
    const reds = [0, 1, 2, 3].map((p) => image.data[p * 4]);
    assert.deepEqual(reds, [3, 3, 6, 9]);
  });

  it("skips the image id", () => {
    const image = readTga(buildTga({ ...RED_BLUE, idLength: 3 }));
    assert.equal(image.data[0], 255);
  });

  it("rejects run-length data longer than the image", () => {
    const data = [0x83, 1, 2, 3];
    assert.throws(
      () => readTga(buildTga({ width: 2, height: 1, type: 10, bits: 24, data })),
      AssetError,
    );
  });

  it("makes no room for an image that the file is too short for", () => {
    for (const type of [2, 10]) {
      const bytes = buildTga({ ...RED_BLUE, type });
      bytes.fill(0x20, 12, 16); // the width and the height
      const made = buffersMadeBy(() => assert.throws(() => readTga(bytes), /outside the file/));
      assert.ok(made < 1_000_000, `${made} bytes`);
    }
  });

  it("rejects colour-mapped images and 16-bit pixels", () => {
    assert.throws(() => readTga(buildTga({ ...RED_BLUE, type: 1 })), AssetError);
    assert.throws(() => readTga(buildTga({ ...RED_BLUE, bits: 16 })), AssetError);
  });

  it("rejects every truncated prefix and survives corrupted bytes", () => {
    const bytes = buildTga(RED_BLUE);
    rejectsEveryPrefix(readTga, bytes);
    survivesCorruptedBytes(readTga, bytes);
  });

  describe("with the bottom row first (as a GPU takes a DDS file)", () => {
    // A 3 x 2 grey image as raw pixels 1..6 and as run-length packets (1 2 3 4 4 6), in the file's order.
    const files = (descriptor: number) => [
      buildTga({ width: 3, height: 2, type: 3, bits: 8, descriptor, data: [1, 2, 3, 4, 5, 6] }),
      buildTga({
        width: 3,
        height: 2,
        type: 11,
        bits: 8,
        descriptor,
        data: [0x02, 1, 2, 3, 0x81, 4, 0x00, 6], // 1 2 3, 4 4, 6
      }),
    ];

    it("is the top-first image turned upside down, for every origin", () => {
      for (const descriptor of [0, TOP_TO_BOTTOM, 0x10, TOP_TO_BOTTOM | 0x10]) {
        const [raw] = files(descriptor) as Uint8Array[];
        const top = readTga(raw as Uint8Array);
        assert.deepEqual(readTga(raw as Uint8Array, "bottom-first"), flipRows(top));
      }
    });

    it("leaves the rows as a bottom-left file stores them", () => {
      const [raw] = files(0) as Uint8Array[];
      const greys = [...readTga(raw as Uint8Array, "bottom-first").data].filter(
        (_, i) => i % 4 === 0,
      );
      assert.deepEqual(greys, [1, 2, 3, 4, 5, 6]);
    });

    it("reads run-length files the same way", () => {
      const [, rle] = files(0) as Uint8Array[];
      const top = readTga(rle as Uint8Array);
      assert.deepEqual(readTga(rle as Uint8Array, "bottom-first"), flipRows(top));
    });
  });

  it("makes one array of pixels, whatever the file's origin or packing", () => {
    const pixels = 64 * 64;
    const raw = buildTga({
      width: 64,
      height: 64,
      type: 3,
      bits: 8,
      data: new Array(pixels).fill(7),
    });
    const bytes = buffersMadeBy(() => readTga(raw));
    assert.equal(bytes, pixels * 4);
  });
});
