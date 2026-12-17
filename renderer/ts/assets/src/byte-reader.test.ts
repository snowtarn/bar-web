import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";
import { readS3o } from "./s3o.ts";
import { buildS3o } from "./testing/fixtures.ts";

const reader = (...bytes: number[]) => new ByteReader(Uint8Array.from(bytes), "test");

describe("ByteReader", () => {
  it("reads little-endian integers and floats", () => {
    const r = reader(1, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0, 0, 0x80, 0x3f);
    assert.deepEqual([r.u32(0, "a"), r.i32(4, "b"), r.f32(8, "c")], [1, -1, 1]);
  });

  it("rejects reads outside the data, including negative and fractional offsets", () => {
    const r = reader(1, 2, 3, 4);
    for (const offset of [1, -1, 0.5, 4]) {
      assert.throws(() => r.u32(offset, "field"), AssetError);
    }
    assert.throws(() => r.slice(0, 5, "field"), /field.*outside the file/);
  });

  it("reads a zero-terminated string and rejects an unterminated one", () => {
    assert.deepEqual(reader(0x61, 0x62, 0, 0x63).cstring(0, "s"), { text: "ab", end: 3 });
    assert.throws(() => reader(0x61, 0x62).cstring(0, "s"), /not terminated/);
  });

  it("copies independently of the source, even for a Node Buffer", () => {
    const source = Buffer.from([1, 2, 3, 4]);
    const copy = new ByteReader(source, "test").copy(0, 4, "x");
    source[0] = 9;
    assert.equal(copy[0], 1);
  });
});

describe("input that is a view into a larger buffer", () => {
  it("is read from its own start, with aligned data copied out", () => {
    const model = buildS3o({
      root: { name: "p", vertices: [[0, 0, 0, 0, 1, 0, 0, 0]], indices: [0, 0, 0] },
    });
    const backing = new Uint8Array(model.length + 7);
    backing.set(model, 3);
    const view = backing.subarray(3, 3 + model.length);
    assert.deepEqual([...readS3o(view).indices], [0, 0, 0]);
  });
});
