// How the viewer reads unit models and textures through the engine's asset channel. Textures stay
// block-compressed when the device takes BC; otherwise they are decoded to RGBA8 up to
// MAX_DECODED_SIZE (a 4096x4096 BC3 texture would take 85 MiB as RGBA8 with its mips). A phone
// variant (KTX2) is taken as it is.
// PNG is decoded through a 2D canvas, which premultiplies alpha and loses the colour of fully
// transparent pixels. Only raptor (chicken) textures are PNG, and alpha below 0.5 is cut away anyway.
// The canvas is kept in memory (willReadFrequently): reading one back from the GPU holds the page
// until the GPU process has compiled the renderer's pipelines.

import {
  ddsForUpload,
  ddsUpTo,
  imageForUpload,
  isKtx2,
  readDds,
  readKtx2,
  readS3o,
  readTga,
  tgaForUpload,
} from "../../../renderer/ts/assets/dist/index.js";
import { withFinerModels } from "./finer-models.mjs";
import { JET_TABLE } from "./jet-table.mjs";
import { ORB_TABLE } from "./orb-table.mjs";
import { PLATE_TABLE } from "./plate-table.mjs";
import { readLostAgain } from "./read-again.mjs";
import { WAKE_TABLE } from "./wake-table.mjs";
import { WEAPON_TABLE } from "./weapon-table.mjs";
import { WRECK_TABLE } from "./wreck-table.mjs";

export const MAX_DECODED_SIZE = 1024;

export async function decodePng(bytes) {
  const options = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
  const bitmap = await createImageBitmap(new Blob([bytes]), options);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width, height, data: new Uint8Array(data.buffer) };
}

function phoneVariant(bytes) {
  const { format, levels } = readKtx2(bytes);
  return { format, levels };
}

export async function parseTexture(bytes, path, bc) {
  if (isKtx2(bytes)) return phoneVariant(bytes);
  const lower = path.toLowerCase();
  if (lower.endsWith(".dds"))
    return ddsForUpload(readDds(bytes), { bc, maxDecodedSize: MAX_DECODED_SIZE });
  if (lower.endsWith(".tga")) return tgaForUpload(bytes);
  if (lower.endsWith(".png")) return imageForUpload(await decodePng(bytes));
  throw new Error(`unknown texture format: ${path}`);
}

// preview: a texture's preview by path, or null (watch/assets.mjs previewReader); absent: none.
export function modelAssets(fetch, { bc, preview }) {
  return {
    fetch,
    ...(preview ? { preview } : {}),
    parseModel: readS3o,
    parseTexture: (bytes, path) => parseTexture(bytes, path, bc),
  };
}

// The second argument: page-reads.mjs pageReads. The whole textures, which are large, come one at a
// time and after the rest, so that a new unit's model finds the line half free at worst.
// `finer`: models that go before the game's own (finer-models.mjs).
export function enableModels(viewer, { readModel, preview, atOnce }, { bc = true, finer } = {}) {
  const own = modelAssets(readModel, { bc: bc && viewer.supportsBc, preview });
  const assets = finer ? withFinerModels(own, finer) : own;
  viewer.enableModels(assets, { normals: true, concurrency: atOnce, largeAlone: true });
  readLostAgain(finer ? [viewer, finer] : [viewer]);
}

// BAR's decal atlas is 4096 texels a side; the publish step stores this level and below
// (tools/replay asset-set.ts).
export const DECAL_ATLAS_SIZE = 1024;

// The craters' and the ground plates' atlases, down to the same size, or their phone variants.
export function decalAssets(fetch, { bc }) {
  return {
    fetch,
    parseAtlas: async (bytes) =>
      isKtx2(bytes)
        ? phoneVariant(bytes)
        : ddsForUpload(ddsUpTo(readDds(bytes), DECAL_ATLAS_SIZE), {
            bc,
            maxDecodedSize: DECAL_ATLAS_SIZE,
          }),
  };
}

/** Draws what BAR's own widgets add: scorch marks, dark ground around buildings and wrecks, jet flames, foam. */
export function enableDecals(viewer, fetch, { bc }) {
  viewer.enableJets(JET_TABLE);
  viewer.enableOrbs(ORB_TABLE);
  viewer.enableWakes(WAKE_TABLE);
  viewer.enableWeaponEffects(WEAPON_TABLE);
  viewer.enableWreckPlates(WRECK_TABLE);
  const assets = decalAssets(fetch, { bc: bc && viewer.supportsBc });
  return Promise.all([
    viewer.enableCraters(assets),
    viewer.enableGroundPlates(assets, PLATE_TABLE),
  ]);
}

export function iconAssets(fetch) {
  return {
    fetch,
    decode: async (bytes, path) => {
      const lower = path.toLowerCase();
      if (lower.endsWith(".png")) return decodePng(bytes);
      if (lower.endsWith(".tga")) return readTga(bytes);
      throw new Error(`unknown icon format: ${path}`);
    },
  };
}

export function modelSummary(viewer) {
  const report = viewer.models;
  if (!report) return null;
  const { failed, textureFailures, ...loader } = report.loader;
  return {
    ...loader,
    failedCount: failed.length,
    textureFailureCount: textureFailures.length,
    gpu: { ...report.gpu },
    definitionsSeen: report.definitionsSeen,
    pieces: { ...report.pieces },
    paletteBytes: report.paletteBytes,
  };
}
