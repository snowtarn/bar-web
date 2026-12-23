import assert from "node:assert/strict";
import { test } from "node:test";
import { writeKtx2 } from "../../../renderer/ts/assets/dist/index.js";
import { decalAssets, decodePng } from "./model-assets.mjs";

// A picture and canvas of 2 by 1 pixels; asked: the options each 2D context was asked for with.
function fakePictures(t, pixels) {
  const asked = [];
  globalThis.createImageBitmap = async () => ({ width: 2, height: 1 });
  globalThis.OffscreenCanvas = class {
    getContext(_kind, options) {
      asked.push(options);
      const read = { width: 2, height: 1, data: Uint8ClampedArray.from(pixels) };
      return { drawImage() {}, getImageData: () => read };
    }
  };
  t.after(() => {
    delete globalThis.createImageBitmap;
    delete globalThis.OffscreenCanvas;
  });
  return asked;
}

test("a PNG's pixels are read back from a canvas in memory, not from the GPU", async (t) => {
  const pixels = [1, 2, 3, 255, 4, 5, 6, 255];
  const asked = fakePictures(t, pixels);
  const image = await decodePng(new Uint8Array());
  assert.deepEqual(image, { width: 2, height: 1, data: Uint8Array.from(pixels) });
  assert.deepEqual(asked, [{ willReadFrequently: true }]);
});

test("a decal atlas may be a phone variant", async () => {
  const blocks = new Uint8Array(16).fill(7);
  const file = writeKtx2("astc-8x8-unorm", 8, 8, 1, [blocks]);
  const atlas = await decalAssets(null, { bc: false }).parseAtlas(file);
  assert.equal(atlas.format, "astc-8x8-unorm");
  assert.deepEqual([...atlas.levels[0].data], [...blocks]);
});
