import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import type { SmfMap } from "./smf.ts";
import { readSmt } from "./smt.ts";
import { buildSmt } from "./testing/fixtures.ts";
import { pageBytesPerRow, pageTilesFor, tilePages } from "./tile-pages.ts";

// A map of 2 x 2 tiles (8 x 8 squares) from two tile files of two tiles each:
// tile numbers 0..3 (2 and 3 are the second file's 0 and 1).
function map(tileIndex: number[]): SmfMap {
  const tileFiles = [
    { name: "a.smt", numTiles: 2 },
    { name: "b.smt", numTiles: 2 },
  ];
  return { width: 8, height: 8, tileFiles, tileIndex: Uint32Array.from(tileIndex) } as SmfMap;
}

const smts = () => [readSmt(buildSmt(2)), readSmt(buildSmt(2))];
// The first byte of a tile's mip 0 in buildSmt's data: (tile within its file) % 256.
const firstByte = (page: Uint8Array, layerBytes: number, layer: number) => page[layer * layerBytes];

describe("tilePages", () => {
  it("cuts the map into pages of the given tiles a side", () => {
    const pages = tilePages(map([0, 1, 2, 3]), smts(), 1);
    assert.deepEqual([pages.pagesX, pages.pagesZ, pages.pageTexels], [2, 2, 32]);
    assert.deepEqual(
      pages.levels.map((l) => l.length),
      [4 * 512, 4 * 128, 4 * 32, 4 * 8],
    );
  });

  it("puts each tile on its page, from its own tile file", () => {
    const pages = tilePages(map([1, 0, 3, 2]), smts(), 1);
    const level = pages.levels[0] as Uint8Array;
    assert.deepEqual(
      [0, 1, 2, 3].map((layer) => firstByte(level, 512, layer)),
      [1, 0, 1, 0],
    );
  });

  it("lays a page's tiles out in rows of blocks", () => {
    const pages = tilePages(map([0, 1, 2, 3]), smts(), 2);
    assert.equal(pageBytesPerRow(pages, 0), 16 * 8); // 64 texels: 16 blocks
    const level = pages.levels[0] as Uint8Array;
    // tile 1 (tx 1, tz 0) starts 8 blocks into the first row; its second block row one page row down
    assert.equal(level[8 * 8], 1);
    assert.equal(level[16 * 8 + 8 * 8], (1 + 8 * 8) % 256);
    // tile 2 (b.smt's 0; tx 0, tz 1) starts 8 block rows down
    assert.equal(level[8 * 16 * 8], 0);
  });

  it("copies the smallest mip, one block per tile", () => {
    const pages = tilePages(map([0, 1, 2, 3]), smts(), 2);
    const level = pages.levels[3] as Uint8Array;
    assert.deepEqual([level[0], level[8]], [672 % 256, (1 + 672) % 256]);
  });

  it("rejects a tile number beyond the tile files", () => {
    assert.throws(() => tilePages(map([0, 1, 2, 4]), smts(), 1), /not in any tile file/);
  });
});

test("pages are as few and as full as can be, at most 128 tiles a side", () => {
  assert.equal(pageTilesFor(384, 384), 128); // Supreme Isthmus: 3 x 3 pages of 4096 texels
  assert.equal(pageTilesFor(224, 224), 112); // Isidis Crack: 2 x 2 pages of 3584
  assert.equal(pageTilesFor(64, 32), 64);
});
