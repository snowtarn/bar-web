import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";
import { levelLayout, type TextureLevel } from "./texture.ts";

const MAGIC = "spring map file\0";
const HEADER_SIZE = 80;
const MINIMAP_SIZE = 1024;
const MINIMAP_MIPS = 9;
const MINIMAP_BYTES = 699048;
const MAX_MAP_SQUARES = 65536;
const EXTRA_VEGETATION = 1;

interface SmfTileFile {
  /** File name as stored (the engine looks it up under `maps/`). */
  name: string;
  /** Tiles taken from this file: global tile numbers continue from the previous file. */
  numTiles: number;
}

interface SmfFeature {
  type: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  relativeSize: number;
}

export interface SmfMap {
  mapId: number;
  /** Map size in squares of `squareSize` elmos; a multiple of 128. */
  width: number;
  height: number;
  squareSize: number;
  minHeight: number;
  maxHeight: number;
  /** Raw 16 bit heights, `(width + 1) * (height + 1)` of them, row by row. */
  heightmap: Uint16Array;
  /** Ground type per 2x2 squares: `width / 2 * height / 2` bytes. */
  typeMap: Uint8Array;
  /** Metal per 2x2 squares: `width / 2 * height / 2` bytes. */
  metalMap: Uint8Array;
  /** The 1024x1024 BC1 minimap, nine mip levels. */
  minimap: TextureLevel[];
  tileFiles: SmfTileFile[];
  numTiles: number;
  /** Tile numbers, `width / 4 * height / 4` of them, row by row; 32x32 texels each. */
  tileIndex: Uint32Array;
  featureTypes: string[];
  features: SmfFeature[];
  /** The grass map, `width / 4 * height / 4` bytes, when the map has one. */
  vegetation: Uint8Array | null;
}

/** Which tile file and which tile within it a global tile number refers to. */
export function locateTile(
  map: Pick<SmfMap, "tileFiles">,
  tile: number,
): { file: number; tile: number } {
  let first = 0;
  for (const [file, { numTiles }] of map.tileFiles.entries()) {
    if (tile < first + numTiles) {
      return { file, tile: tile - first };
    }
    first += numTiles;
  }
  throw new AssetError(`SMF: tile ${tile} is not in any tile file`);
}

/** Parse a map file (`.smf`). Throws `AssetError` on truncated or malformed data. */
export function readSmf(bytes: Uint8Array): SmfMap {
  const reader = new ByteReader(bytes, "SMF");
  const magic = new TextDecoder("latin1").decode(reader.slice(0, 16, "magic"));
  if (magic !== MAGIC) {
    throw new AssetError("SMF: not a map file (bad magic)");
  }
  if (reader.i32(16, "version") !== 1) {
    throw new AssetError("SMF: unsupported version");
  }
  const width = reader.i32(24, "map width");
  const height = reader.i32(28, "map height");
  checkSize(width, height);
  const minHeight = reader.f32(44, "min height");
  const maxHeight = reader.f32(48, "max height");
  const pointers = {
    heightmap: reader.i32(52, "heightmap pointer"),
    typeMap: reader.i32(56, "type map pointer"),
    tiles: reader.i32(60, "tiles pointer"),
    minimap: reader.i32(64, "minimap pointer"),
    metalMap: reader.i32(68, "metal map pointer"),
    features: reader.i32(72, "features pointer"),
  };
  const tiles = readTiles(reader, pointers.tiles, (width / 4) * (height / 4));
  const features = readFeatures(reader, pointers.features);
  return {
    mapId: reader.i32(20, "map id"),
    width,
    height,
    squareSize: reader.i32(32, "square size"),
    minHeight,
    maxHeight,
    heightmap: readHeightmap(reader, pointers.heightmap, (width + 1) * (height + 1)),
    typeMap: reader.copy(pointers.typeMap, (width / 2) * (height / 2), "type map"),
    metalMap: reader.copy(pointers.metalMap, (width / 2) * (height / 2), "metal map"),
    minimap: readMinimap(reader, pointers.minimap),
    ...tiles,
    ...features,
    vegetation: readVegetation(reader, (width / 4) * (height / 4)),
  };
}

function checkSize(width: number, height: number): void {
  const valid = (n: number) => n > 0 && n % 128 === 0 && n <= MAX_MAP_SQUARES;
  if (!valid(width) || !valid(height)) {
    throw new AssetError(`SMF: map size ${width}x${height} is not a multiple of 128`);
  }
}

function readHeightmap(reader: ByteReader, offset: number, count: number): Uint16Array {
  const bytes = reader.slice(offset, count * 2, "heightmap");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const heights = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    heights[i] = view.getUint16(i * 2, true);
  }
  return heights;
}

function readMinimap(reader: ByteReader, offset: number): TextureLevel[] {
  reader.check(offset, MINIMAP_BYTES, "minimap");
  const levels: TextureLevel[] = [];
  let at = offset;
  for (let mip = 0; mip < MINIMAP_MIPS; mip++) {
    const size = MINIMAP_SIZE >> mip;
    const layout = levelLayout("bc1-rgba-unorm", size, size);
    const data = reader.slice(at, layout.byteLength, "minimap level");
    levels.push({ face: 0, mip, width: size, height: size, offset: at, data, ...layout });
    at += layout.byteLength;
  }
  return levels;
}

function readTiles(
  reader: ByteReader,
  offset: number,
  indexCount: number,
): Pick<SmfMap, "tileFiles" | "numTiles" | "tileIndex"> {
  const numFiles = reader.i32(offset, "tile file count");
  const numTiles = reader.i32(offset + 4, "tile count");
  if (numFiles < 0 || numFiles > reader.length || numTiles < 0) {
    throw new AssetError(`SMF: bad tile header (${numFiles} files, ${numTiles} tiles)`);
  }
  const tileFiles: SmfTileFile[] = [];
  let at = offset + 8;
  for (let i = 0; i < numFiles; i++) {
    const count = reader.i32(at, "tiles in file");
    const name = reader.cstring(at + 4, "tile file name");
    tileFiles.push({ name: name.text, numTiles: count });
    at = name.end;
  }
  const sum = tileFiles.reduce((total, file) => total + file.numTiles, 0);
  if (tileFiles.some((file) => file.numTiles < 0) || sum !== numTiles) {
    throw new AssetError(`SMF: tile files hold ${sum} tiles, header says ${numTiles}`);
  }
  const tileIndex = readTileIndex(reader, at, indexCount, numTiles);
  return { tileFiles, numTiles, tileIndex };
}

function readTileIndex(
  reader: ByteReader,
  offset: number,
  count: number,
  numTiles: number,
): Uint32Array {
  const bytes = reader.slice(offset, count * 4, "tile index");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const tile = view.getUint32(i * 4, true);
    if (tile >= numTiles) {
      throw new AssetError(`SMF: tile index entry ${i} is ${tile}, only ${numTiles} tiles exist`);
    }
    index[i] = tile;
  }
  return index;
}

function readFeatures(
  reader: ByteReader,
  offset: number,
): Pick<SmfMap, "featureTypes" | "features"> {
  const numTypes = reader.i32(offset, "feature type count");
  const numFeatures = reader.i32(offset + 4, "feature count");
  if (numTypes < 0 || numFeatures < 0 || numTypes > reader.length) {
    throw new AssetError(`SMF: bad feature header (${numTypes} types, ${numFeatures} features)`);
  }
  const featureTypes: string[] = [];
  let at = offset + 8;
  for (let i = 0; i < numTypes; i++) {
    const name = reader.cstring(at, "feature type name");
    featureTypes.push(name.text);
    at = name.end;
  }
  reader.check(at, numFeatures * 24, "features");
  const features: SmfFeature[] = [];
  for (let i = 0; i < numFeatures; i++, at += 24) {
    const type = featureTypes[reader.i32(at, "feature type")];
    if (type === undefined) {
      throw new AssetError(`SMF: feature ${i} has an unknown type`);
    }
    features.push({
      type,
      x: reader.f32(at + 4, "feature x"),
      y: reader.f32(at + 8, "feature y"),
      z: reader.f32(at + 12, "feature z"),
      rotation: reader.f32(at + 16, "feature rotation"),
      relativeSize: reader.f32(at + 20, "feature size"),
    });
  }
  return { featureTypes, features };
}

/** The extra headers follow the main header; only the vegetation one is understood. */
function readVegetation(reader: ByteReader, size: number): Uint8Array | null {
  const count = reader.i32(76, "extra header count");
  if (count < 0 || count > reader.length) {
    throw new AssetError(`SMF: bad extra header count ${count}`);
  }
  let at = HEADER_SIZE;
  for (let i = 0; i < count; i++) {
    const headerSize = reader.i32(at, "extra header size");
    if (headerSize < 8) {
      throw new AssetError(`SMF: extra header of ${headerSize} bytes`);
    }
    if (reader.i32(at + 4, "extra header type") === EXTRA_VEGETATION) {
      return reader.copy(reader.i32(at + 8, "vegetation pointer"), size, "vegetation map");
    }
    at += headerSize;
  }
  return null;
}
