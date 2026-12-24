// The ground's textures beyond the minimap (tiles, splat distribution, splat and blend normals,
// specular), read via `read(path)` (bytes or null). What cannot be read is left out and the
// shader does without it; the result says what was used.

import {
  ddsForUpload,
  halve,
  isKtx2,
  mipChain,
  pageTilesFor,
  readDds,
  readKtx2,
  readSmt,
  readTga,
  tilePages,
} from "../../../renderer/ts/assets/dist/index.js";
import { groundBytes } from "../../../renderer/ts/scene/dist/index.js";
import { decodePng } from "./model-assets.mjs";

const MAX_DECODED_SIZE = 2048; // without BC
const SPECULAR_MAX_SIZE = 2048;

const isReduced = (options) => options.level === "reduced";
const isDds = (path) => path.toLowerCase().endsWith(".dds");

// A DDS file's top level, decoded. Pinewood Derby's splat normals are DXT5: without this
// its whole ground would fall back to the minimap.
function ddsImage(bytes) {
  const { format, levels } = ddsForUpload(readDds(bytes), { bc: false, maxDecodedSize: Infinity });
  const [top] = levels;
  const { width, height } = top;
  if (format === "bgra8unorm") return { width, height, data: redBlueSwapped(top.data) };
  if (format !== "rgba8unorm") throw new Error(`a ${format} DDS where an RGBA image is needed`);
  return { width, height, data: top.data };
}

function redBlueSwapped(bgra) {
  const rgba = Uint8Array.from(bgra);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = bgra[i + 2];
    rgba[i + 2] = bgra[i];
  }
  return rgba;
}

async function readImage(bytes, path) {
  const lower = path.toLowerCase();
  if (isDds(path)) return ddsImage(bytes);
  if (lower.endsWith(".tga")) return readTga(bytes);
  if (lower.endsWith(".png")) return decodePng(bytes);
  throw new Error(`unsupported image: ${path}`);
}

// DDS levels as stored (or decoded) up to `maxSize`; other images keep file row order (the engine flips only DDS).
export async function mapTexture(bytes, path, { bc, maxSize }) {
  if (isKtx2(bytes)) return phoneTexture(readKtx2(bytes), maxSize);
  if (isDds(path)) {
    const upload = ddsForUpload(readDds(bytes), { bc, maxDecodedSize: MAX_DECODED_SIZE });
    const levels = upload.levels.filter((l) => Math.max(l.width, l.height) <= maxSize);
    return { format: upload.format, levels };
  }
  return { format: "rgba8unorm", levels: mipChain(await readImage(bytes, path)) };
}

function phoneTexture(ktx, maxSize) {
  return { format: ktx.format, levels: ktx.levels.filter((l) => l.width <= maxSize) };
}

function phoneSplatNormals(files) {
  const textures = files.map(({ bytes }) => readKtx2(bytes));
  if (new Set(textures.map((t) => t.format)).size > 1)
    throw new Error("the splat normals' variants differ in format");
  return textures.map((t) => phoneTexture(t, Math.min(...textures.map((x) => x.width))));
}

// The four splat normals at the smallest of their sizes: the array needs one size, and
// enlarging the others costs four times the memory for nothing a picture shows.
export async function splatNormals(files) {
  const phone = files.filter(({ bytes }) => isKtx2(bytes)).length;
  if (phone === files.length) return phoneSplatNormals(files);
  if (phone > 0) throw new Error("the splat normals are partly phone variants");
  const images = await Promise.all(files.map(({ bytes, path }) => readImage(bytes, path)));
  const size = Math.min(...images.map((i) => i.width));
  return images.map((image) => {
    let level = image;
    while (level.width > size) level = halve(level);
    return { format: "rgba8unorm", levels: mipChain(level) };
  });
}

async function specularTexture(bytes, path, options) {
  const maxSize = isReduced(options)
    ? Math.min(options.maxSize, SPECULAR_MAX_SIZE)
    : options.maxSize;
  const texture = await mapTexture(bytes, path, { ...options, maxSize });
  return { ...texture, levels: texture.levels.filter((l) => l.width <= maxSize) };
}

async function blendNormals(bytes, path, options) {
  const texture = await mapTexture(bytes, path, options);
  if (texture.levels.length === 0) throw new Error("no stored level is small enough");
  return texture;
}

function phoneTiles(smf, ktx) {
  const pageTiles = pageTilesFor(smf.width / 4, smf.height / 4);
  const pagesX = Math.ceil(smf.width / 4 / pageTiles);
  const pagesZ = Math.ceil(smf.height / 4 / pageTiles);
  if (ktx.layers !== pagesX * pagesZ) throw new Error(`tile pages: ${ktx.layers} layers`);
  const levels = ktx.levels.map((l) => l.data);
  return {
    pagesX,
    pagesZ,
    pageTexels: pageTiles * 32,
    levels,
    format: ktx.format,
    size: ktx.width,
  };
}

export async function tiles(smf, read) {
  const files = [];
  for (const file of smf.tileFiles) {
    const bytes = await read(`maps/${file.name}`);
    if (!bytes) throw new Error(`tile file maps/${file.name} not found`);
    files.push(bytes);
  }
  if (files.length === 1 && isKtx2(files[0])) return phoneTiles(smf, readKtx2(files[0]));
  return tilePages(smf, files.map(readSmt), pageTilesFor(smf.width / 4, smf.height / 4));
}

async function file(read, path, used, key) {
  if (!path) return null;
  const bytes = await read(path);
  used[key] = bytes ? { path, bytes: bytes.length } : { path, missing: true };
  return bytes;
}

// Without a small enough level the shader takes the lighting record's colour and exponent.
async function loadSpecular(record, read, options, used, parts) {
  const bytes = await file(read, record.specularTex, used, "specular");
  if (!bytes) return;
  const texture = await specularTexture(bytes, record.specularTex, options);
  if (texture.levels.length > 0) parts.specular = texture;
  else used.specular = { skipped: "no stored level is small enough: the lighting's colour" };
}

async function loadParts(record, smf, read, options, used) {
  const step = (name) => options.step?.(`map: ${name}`);
  const parts = {
    tiles: null,
    distribution: null,
    splatNormals: null,
    blendNormals: null,
    specular: null,
  };
  step("tiles");
  if (options.bc || options.phoneTiles) parts.tiles = await tiles(smf, read);
  else used.tiles = { skipped: "the device has no BC and no phone tiles: the minimap alone" };
  step("distribution");
  const distribution = await file(read, record.splatDistrTex, used, "distribution");
  if (distribution)
    parts.distribution = await mapTexture(distribution, record.splatDistrTex, options);
  const normals = [];
  step("splat normals");
  for (const [i, path] of record.splatDetailNormalTex.entries()) {
    const bytes = await file(read, path, used, `splatNormal${i + 1}`);
    if (bytes) normals.push({ bytes, path });
  }
  if (normals.length === 4) parts.splatNormals = await splatNormals(normals);
  step("blend normals");
  const blend = await file(read, record.blendNormalsTex, used, "blendNormals");
  if (blend)
    parts.blendNormals = await blendNormals(blend, record.blendNormalsTex, options).catch((e) => {
      used.blendNormals = { skipped: `drawn without them: ${e.message}` };
      return null;
    });
  step("specular");
  if (options.specular !== false) await loadSpecular(record, read, options, used, parts);
  else
    used.specular = {
      skipped: "ground specular is off: the exponent and colour from the lighting",
    };
  return parts;
}

// options: level (full or reduced), bc, maxSize (the device's largest texture side),
// phoneTiles (the tile file points at the phone set's pages), specular (false: not fetched).
export async function loadGround(viewer, smf, read, options) {
  const record = viewer.groundRecord();
  if (!record) return { skipped: "the block has no ground record" };
  const started = performance.now();
  const used = {};
  const parts = await loadParts(record, smf, read, options, used);
  const ground = {
    record,
    ...parts,
    flipDistribution: isDds(record.splatDistrTex),
    flipBlendNormals: isDds(record.blendNormalsTex),
    flipSpecular: isDds(record.specularTex),
  };
  viewer.setGround(ground);
  return {
    used,
    tiles: parts.tiles && {
      pagesX: parts.tiles.pagesX,
      pagesZ: parts.tiles.pagesZ,
      pageTexels: parts.tiles.pageTexels,
    },
    gpuBytes: groundBytes(ground),
    ms: Math.round(performance.now() - started),
  };
}
