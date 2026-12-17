// A texture's levels as RGBA8 images, exactly as the pages would upload the
// original (rows in the same order, the same mips), so that a variant is the
// same texture in another format: a DDS file's stored levels decoded (no level
// above MAX_SIDE, as the pages load them); a unit's TGA or PNG flipped and box
// filtered (imageForUpload); a map's TGA or PNG box filtered, not flipped
// (player/viewer/ground-textures.mjs); the tiles as the pages' BC1 pages decoded
// (tilePages, one layer per page); the minimap's BC1 levels decoded.
import {
  bcDecoder,
  flipRows,
  mipChain,
  pageBytesPerRow,
  pageTilesFor,
  type RgbaImage,
  readDds,
  readSmf,
  readSmt,
  readTga,
  type SmfMap,
  type TextureKind,
  tilePages,
} from "../../../../renderer/ts/assets/src/index.ts";
import { decodePng } from "../common/png.ts";

/** The largest side the pages load (the WebGPU backend's MAX_LOADED_SIDE). */
export const MAX_SIDE = 8192;

/** Per layer, the levels (level 0 first). A plain texture has one layer. */
export type Layers = RgbaImage[][];

const bgraToRgba = (image: RgbaImage): RgbaImage => {
  const data = new Uint8Array(image.data);
  for (let i = 0; i < data.length; i += 4)
    [data[i], data[i + 2]] = [data[i + 2] as number, data[i] as number];
  return { ...image, data };
};

function ddsLevels(bytes: Uint8Array): RgbaImage[] {
  const dds = readDds(bytes);
  const levels = dds.levels.filter((l) => l.face === 0 && Math.max(l.width, l.height) <= MAX_SIDE);
  if (dds.format === "rgba8unorm") return levels;
  if (dds.format === "bgra8unorm") return levels.map(bgraToRgba);
  const decode = bcDecoder(dds.format);
  if (!decode) throw new Error(`no decoder for ${dds.format}`);
  return levels.map(decode);
}

function readImage(bytes: Uint8Array, path: string): RgbaImage {
  if (path.endsWith(".tga")) return readTga(bytes);
  if (path.endsWith(".png")) return decodePng(bytes);
  throw new Error(`not an image: ${path}`);
}

/** The levels of a texture file of `kind` (not tiles: see tileLayers). */
export function fileLevels(bytes: Uint8Array, path: string, kind: TextureKind): RgbaImage[] {
  if (kind === "minimap") return minimapLevels(readSmf(bytes));
  if (path.endsWith(".dds")) return ddsLevels(bytes);
  const image = readImage(bytes, path);
  return mipChain(kind === "unit" ? flipRows(image) : image);
}

function minimapLevels(smf: SmfMap): RgbaImage[] {
  const decode = bcDecoder("bc1-rgba-unorm");
  if (!decode) throw new Error("no BC1 decoder");
  return smf.minimap.map(decode);
}

/** The map's tile pages as the pages build them, decoded: per page, its four levels. */
export function tileLayers(
  smfBytes: Uint8Array,
  smtBytes: Uint8Array[],
): { layers: Layers; pageTexels: number } {
  const smf = readSmf(smfBytes);
  const pages = tilePages(smf, smtBytes.map(readSmt), pageTilesFor(smf.width / 4, smf.height / 4));
  const decode = bcDecoder("bc1-rgba-unorm");
  if (!decode) throw new Error("no BC1 decoder");
  const count = pages.pagesX * pages.pagesZ;
  const layers: Layers = Array.from({ length: count }, () => []);
  pages.levels.forEach((level, mip) => {
    const texels = pages.pageTexels >> mip;
    const pageBytes = pageBytesPerRow(pages, mip) * (texels / 4);
    for (let page = 0; page < count; page++) {
      const data = level.subarray(page * pageBytes, (page + 1) * pageBytes);
      (layers[page] as RgbaImage[]).push(decode({ width: texels, height: texels, data }));
    }
  });
  return { layers, pageTexels: pages.pageTexels };
}
