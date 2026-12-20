// How the viewer reads unit models and textures through the engine's asset channel. Textures stay
// block-compressed when the device takes BC; otherwise they are decoded to RGBA8 up to
// MAX_DECODED_SIZE (a 4096x4096 BC3 texture would take 85 MiB as RGBA8 with its mips). A phone
// variant (KTX2) is taken as it is.
// PNG is decoded through a 2D canvas, which premultiplies alpha and loses the colour of fully
// transparent pixels. Only raptor (chicken) textures are PNG, and alpha below 0.5 is cut away anyway.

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

export const MAX_DECODED_SIZE = 1024;

export async function decodePng(bytes) {
  const options = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
  const bitmap = await createImageBitmap(new Blob([bytes]), options);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width, height, data: new Uint8Array(data.buffer) };
}

export async function parseTexture(bytes, path, bc) {
  if (isKtx2(bytes)) {
    const { format, levels } = readKtx2(bytes);
    return { format, levels };
  }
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

// BAR's decal atlas is 4096 texels a side; the publish step stores this level and below
// (tools/replay asset-set.ts).
export const CRATER_ATLAS_SIZE = 1024;

export function craterAssets(fetch, { bc }) {
  return {
    fetch,
    parseAtlas: async (bytes) =>
      ddsForUpload(ddsUpTo(readDds(bytes), CRATER_ATLAS_SIZE), {
        bc,
        maxDecodedSize: CRATER_ATLAS_SIZE,
      }),
  };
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
