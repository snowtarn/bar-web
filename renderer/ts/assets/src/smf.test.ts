import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AssetError } from "./errors.ts";
import { locateTile, readSmf } from "./smf.ts";
import { buildSmf, type SmfSpec } from "./testing/fixtures.ts";
import { parsesOrFailsCleanly, survivesCorruptedBytes } from "./testing/robustness.ts";

const read = (spec: SmfSpec = {}) => readSmf(buildSmf(spec).bytes);

describe("readSmf", () => {
  it("reads the header", () => {
    const map = read({ minHeight: -20, maxHeight: 300 });
    assert.deepEqual(
      [map.width, map.height, map.squareSize, map.minHeight, map.maxHeight, map.mapId],
      [128, 128, 8, -20, 300, 0x1234],
    );
  });

  it("reads the heightmap, one more than the map size in each direction", () => {
    const map = read();
    assert.equal(map.heightmap.length, 129 * 129);
    assert.deepEqual([...map.heightmap.subarray(0, 3)], [0, 1, 2]);
  });

  it("reads the metal map and type map at half the map size", () => {
    const map = read();
    assert.equal(map.metalMap.length, 64 * 64);
    assert.equal(map.typeMap.length, 64 * 64);
    assert.deepEqual([...map.metalMap.subarray(254, 258)], [254, 255, 0, 1]);
  });

  it("reads the minimap as nine BC1 levels from 1024 down to 4 texels", () => {
    const { minimap } = read();
    assert.deepEqual(
      minimap.map((l) => l.width),
      [1024, 512, 256, 128, 64, 32, 16, 8, 4],
    );
    assert.equal(
      minimap.reduce((sum, l) => sum + l.byteLength, 0),
      699048,
    );
  });

  it("reads the tile files and the tile index", () => {
    const map = read({
      tileFiles: [
        { name: "one.smt", numTiles: 2 },
        { name: "two.smt", numTiles: 3 },
      ],
    });
    assert.deepEqual(map.tileFiles, [
      { name: "one.smt", numTiles: 2 },
      { name: "two.smt", numTiles: 3 },
    ]);
    assert.equal(map.numTiles, 5);
    assert.equal(map.tileIndex.length, 32 * 32);
    assert.deepEqual([...map.tileIndex.subarray(0, 6)], [0, 1, 2, 3, 4, 0]);
  });

  it("reads the feature types and features", () => {
    const map = read({
      featureTypes: ["tree", "rock"],
      features: [{ type: 1, x: 10, y: 20, z: 30 }],
    });
    assert.deepEqual(map.featureTypes, ["tree", "rock"]);
    assert.deepEqual(
      [map.features[0]?.type, map.features[0]?.x, map.features[0]?.z],
      ["rock", 10, 30],
    );
  });

  it("reads the vegetation map when present and reports null otherwise", () => {
    assert.equal(read({ vegetation: true }).vegetation?.length, 32 * 32);
    assert.equal(read().vegetation, null);
  });

  it("rejects a size that is not a multiple of 128", () => {
    assert.throws(() => read({ size: 100 }), /multiple of 128/);
  });

  it("rejects a bad magic number", () => {
    const { bytes } = buildSmf();
    bytes[0] = 0;
    assert.throws(() => readSmf(bytes), /not a map file/);
  });

  it("rejects a tile index entry past the tile count", () => {
    const { bytes, layout } = buildSmf();
    const tileIndexAt = layout.tilesPtr + 8 + 4 + "a.smt".length + 1;
    new DataView(bytes.buffer).setUint32(tileIndexAt, 3, true);
    assert.throws(() => readSmf(bytes), /only 3 tiles/);
  });

  it("rejects tile files that do not add up to the tile count", () => {
    const { bytes, layout } = buildSmf();
    new DataView(bytes.buffer).setInt32(layout.tilesPtr + 4, 99, true);
    assert.throws(() => readSmf(bytes), /tile files hold/);
  });

  it("rejects a section pointer outside the file", () => {
    const { bytes } = buildSmf();
    new DataView(bytes.buffer).setInt32(52, bytes.length, true); // heightmap pointer
    assert.throws(() => readSmf(bytes), /outside the file/);
  });

  it("rejects truncation at and around every section", () => {
    const { bytes, layout } = buildSmf({
      featureTypes: ["tree"],
      features: [{ type: 0, x: 1, y: 2, z: 3 }],
      vegetation: true,
    });
    const sections = Object.values(layout).filter((at) => at > 0);
    const prefixes = [0, 1, 15, 16, 79, ...sections.flatMap((s) => [s, s + 1, s + 7])];
    for (const at of prefixes.filter((length) => length < bytes.length)) {
      assert.throws(() => readSmf(bytes.subarray(0, at)), AssetError, `prefix ${at}`);
    }
    assert.throws(() => readSmf(bytes.subarray(0, bytes.length - 1)), AssetError);
  });

  it("survives corrupted bytes in the header and the tile and feature tables", () => {
    const { bytes, layout } = buildSmf({
      featureTypes: ["tree"],
      features: [{ type: 0, x: 1, y: 2, z: 3 }],
      vegetation: true,
    });
    survivesCorruptedBytes(readSmf, bytes, 100);
    const tail = bytes.subarray(layout.tilesPtr, layout.tilesPtr + 40);
    for (let at = 0; at < tail.length; at++) {
      const copy = bytes.slice();
      copy[layout.tilesPtr + at] = 0xff;
      parsesOrFailsCleanly(readSmf, copy);
    }
  });
});

describe("locateTile", () => {
  const map = {
    tileFiles: [
      { name: "a", numTiles: 2 },
      { name: "b", numTiles: 3 },
    ],
  };

  it("finds the file and the tile within it", () => {
    assert.deepEqual(locateTile(map, 1), { file: 0, tile: 1 });
    assert.deepEqual(locateTile(map, 2), { file: 1, tile: 0 });
    assert.deepEqual(locateTile(map, 4), { file: 1, tile: 2 });
  });

  it("rejects a tile after the last file", () => {
    assert.throws(() => locateTile(map, 5), AssetError);
  });
});
