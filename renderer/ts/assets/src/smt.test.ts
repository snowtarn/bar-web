import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readSmt, SMT_TILE_BYTES } from "./smt.ts";
import { buildSmt } from "./testing/fixtures.ts";
import { rejectsEveryPrefix, survivesCorruptedBytes } from "./testing/robustness.ts";

describe("readSmt", () => {
  it("reads the tile count and the tile data", () => {
    const smt = readSmt(buildSmt(3));
    assert.equal(smt.numTiles, 3);
    assert.equal(smt.tiles.length, 3 * SMT_TILE_BYTES);
  });

  it("rejects other versions and tile sizes", () => {
    assert.throws(() => readSmt(buildSmt(1, { version: 2 })), /unsupported/);
    assert.throws(() => readSmt(buildSmt(1, { tileSize: 64 })), /unsupported/);
  });

  it("rejects every truncation and survives corrupted header bytes", () => {
    const bytes = buildSmt(2);
    rejectsEveryPrefix(readSmt, bytes);
    survivesCorruptedBytes(readSmt, bytes, 40);
  });
});
