// The map's full-resolution colour from its tiles: every 32x32 SMT tile the SMF
// tile index names, copied block by block (BC1, no decoding) into square pages
// of `pageTiles` tiles a side, for a texture array (one layer per page), with
// the tiles' four mip levels. A map's texture is larger than a GPU's largest
// 2D texture (12288 texels a side for Supreme Isthmus), so it is cut into pages.
import { AssetError } from "./errors.ts";
import type { SmfMap } from "./smf.ts";
import { locateTile } from "./smf.ts";
import { SMT_TILE_BYTES, type SmtFile } from "./smt.ts";

const TILE_TEXELS = 32;
const TILE_MIPS = 4;
const BLOCK_BYTES = 8; // BC1
const MIP_OFFSETS = [0, 512, 640, 672]; // within a tile

interface TilePages {
  /** Pages across x and z; page (px, pz) is layer pz * pagesX + px. */
  pagesX: number;
  pagesZ: number;
  /** Texels a side of each page at mip 0 (pageTiles * 32). */
  pageTexels: number;
  /** Tiles across x and z of the map (SMF width / 4, height / 4). */
  tilesX: number;
  tilesZ: number;
  /** Per mip level, every page's BC1 blocks, one page after the other. */
  levels: Uint8Array[];
}

/** The most tiles a page has a side: 4,096 texels. */
const MAX_PAGE_TILES = 128;

/** Tiles a side of square pages of at most MAX_PAGE_TILES tiles, as few and as little wasted as can be. */
export function pageTilesFor(tilesX: number, tilesZ: number): number {
  const tiles = Math.max(tilesX, tilesZ);
  return Math.ceil(tiles / Math.ceil(tiles / MAX_PAGE_TILES));
}

/** Bytes per row of blocks of a page at `mip`. */
export function pageBytesPerRow(pages: Pick<TilePages, "pageTexels">, mip: number): number {
  return ((pages.pageTexels >> mip) / 4) * BLOCK_BYTES;
}

export function tilePages(smf: SmfMap, smts: SmtFile[], pageTiles: number): TilePages {
  if (smts.length !== smf.tileFiles.length)
    throw new AssetError(`SMF: ${smf.tileFiles.length} tile files named, ${smts.length} given`);
  const tilesX = smf.width / 4;
  const tilesZ = smf.height / 4;
  const pages: TilePages = {
    pagesX: Math.ceil(tilesX / pageTiles),
    pagesZ: Math.ceil(tilesZ / pageTiles),
    pageTexels: pageTiles * TILE_TEXELS,
    tilesX,
    tilesZ,
    levels: [],
  };
  const pageCount = pages.pagesX * pages.pagesZ;
  for (let mip = 0; mip < TILE_MIPS; mip++) {
    const pageBytes = pageBytesPerRow(pages, mip) * ((pages.pageTexels >> mip) / 4);
    pages.levels.push(new Uint8Array(pageCount * pageBytes));
  }
  for (let tz = 0; tz < tilesZ; tz++)
    for (let tx = 0; tx < tilesX; tx++) {
      const { file, tile } = locateTile(smf, smf.tileIndex[tz * tilesX + tx] as number);
      copyTile(pages, smts[file] as SmtFile, tile, tx, tz, pageTiles);
    }
  return pages;
}

// Tile `tile` of `smt` into its place (tx, tz) on its page, at every mip level.
function copyTile(
  pages: TilePages,
  smt: SmtFile,
  tile: number,
  tx: number,
  tz: number,
  pageTiles: number,
): void {
  if (tile >= smt.numTiles) throw new AssetError(`SMT: tile ${tile} of ${smt.numTiles}`);
  const layer = Math.floor(tz / pageTiles) * pages.pagesX + Math.floor(tx / pageTiles);
  const [lx, lz] = [tx % pageTiles, tz % pageTiles];
  for (let mip = 0; mip < TILE_MIPS; mip++) {
    const tileBlocks = (TILE_TEXELS >> mip) >> 2; // blocks a side
    const rowBytes = pageBytesPerRow(pages, mip);
    const pageBytes = rowBytes * ((pages.pageTexels >> mip) / 4);
    const source = tile * SMT_TILE_BYTES + (MIP_OFFSETS[mip] as number);
    const level = pages.levels[mip] as Uint8Array;
    for (let r = 0; r < tileBlocks; r++) {
      const from = source + r * tileBlocks * BLOCK_BYTES;
      const to =
        layer * pageBytes + (lz * tileBlocks + r) * rowBytes + lx * tileBlocks * BLOCK_BYTES;
      level.set(smt.tiles.subarray(from, from + tileBlocks * BLOCK_BYTES), to);
    }
  }
}
