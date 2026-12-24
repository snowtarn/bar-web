// Models finer than the game's own, for the Ultra quality: read from the content store once Ultra
// is on, level by level as units are seen near enough (renderer/ts/scene level-loader.ts). Nothing
// is asked for before, and without them (not published, or the list cannot be read) every unit is
// drawn as the game's own model.

import { levelPath, MODEL_SET, readLevel } from "../../../renderer/ts/assets/dist/index.js";
import { fallbackFetch } from "../../shared/data-sources.mjs";
import { assetReader, previewReader } from "../watch/assets.mjs";

// content: {base, fallbacks}
async function readSet(content, fetchFn) {
  const get = fallbackFetch(content.base, content.fallbacks, fetchFn);
  const response = await get(`${content.base.replace(/\/$/, "")}/${MODEL_SET}`);
  return response.ok ? response.json() : null;
}

export function finerModels(content, fetchFn = fetch) {
  const { base, fallbacks } = content;
  let set = null;
  let asked = null;
  const load = async (viewer) => {
    const list = await readSet(content, fetchFn);
    if (!list) return;
    const options = { groups: ["models"], fetchFn, fallbacks };
    set = {
      files: assetReader(list, base, options),
      previews: previewReader(list, base, options),
    };
    viewer.enableLevels({
      index: list,
      fetch: ({ file }) => set.files.read(levelPath(file)),
      parse: readLevel,
    });
  };
  return {
    /** A file of theirs, or null (it is the game's). */
    read: async (path) => set?.files.read(path) ?? null,
    preview: async (path) => set?.previews.read(path) ?? null,
    /** The quality in use, whenever it is set. */
    async qualityIs(name, viewer) {
      if (name !== "ultra") return;
      asked ??= load(viewer).catch((e) => console.warn(`[models] no finer models: ${e}`));
      await asked;
    },
  };
}

/** Asset access (modelAssets) that looks among the finer models' files first. */
export function withFinerModels(assets, finer) {
  const first = (own, others) => async (path) =>
    (await own(path)) ?? (others ? others(path) : null);
  return {
    ...assets,
    fetch: first(finer.read, assets.fetch),
    preview: first(finer.preview, assets.preview),
  };
}
