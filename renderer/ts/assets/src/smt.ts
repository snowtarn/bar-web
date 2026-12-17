import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";

const MAGIC = "spring tilefile\0";
const HEADER_SIZE = 32;
const TILE_SIZE = 32;
const COMPRESSION_DXT1 = 1;

/** Bytes of one tile: a 32x32 BC1 image with four mip levels (32, 16, 8 and 4 texels). */
export const SMT_TILE_BYTES = 512 + 128 + 32 + 8;

export interface SmtFile {
  numTiles: number;
  /** The tile data, `numTiles * SMT_TILE_BYTES` bytes (a view into the file). */
  tiles: Uint8Array;
}

/** Parse a tile file (`.smt`). Throws `AssetError` when the header or size does not fit. */
export function readSmt(bytes: Uint8Array): SmtFile {
  const reader = new ByteReader(bytes, "SMT");
  const magic = new TextDecoder("latin1").decode(reader.slice(0, 16, "magic"));
  if (magic !== MAGIC) {
    throw new AssetError("SMT: not a tile file (bad magic)");
  }
  const version = reader.i32(16, "version");
  const numTiles = reader.i32(20, "tile count");
  const tileSize = reader.i32(24, "tile size");
  const compression = reader.i32(28, "compression type");
  if (version !== 1 || tileSize !== TILE_SIZE || compression !== COMPRESSION_DXT1) {
    throw new AssetError(
      `SMT: unsupported version ${version}, tile size ${tileSize}, compression ${compression}`,
    );
  }
  if (numTiles < 0) {
    throw new AssetError(`SMT: negative tile count ${numTiles}`);
  }
  return { numTiles, tiles: reader.slice(HEADER_SIZE, numTiles * SMT_TILE_BYTES, "tile data") };
}
