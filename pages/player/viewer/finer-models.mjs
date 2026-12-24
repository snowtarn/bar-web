// Models finer than the game's own, for the Ultra quality: read from the page's own address once
// Ultra is on, level by level as units are seen near enough (renderer/ts/scene level-loader.ts).
// Nothing is asked for before. A site that has none answers with a 404 or a page (a login's, say):
// then every unit is drawn as the game's own model. The site's build never holds them.

import {
  halfPath,
  levelPath,
  MODEL_SET,
  readLevel,
} from "../../../renderer/ts/assets/dist/index.js";
import { assetReader, previewReader } from "../watch/assets.mjs";

/** Where a site has them: a folder like a content store's (tools/model-levels model-set.ts). */
export const FINER_MODELS = "/finer-models";

// The list of what there is; null where there is none.
async function readSet(base, fetchFn) {
  const response = await fetchFn(`${base}/${MODEL_SET}`).catch(() => null); // a login elsewhere fails
  if (!response?.ok || /html/i.test(response.headers.get("content-type") ?? "")) return null;
  return response.json().catch(() => null);
}

export function finerModels(fetchFn = fetch, base = FINER_MODELS) {
  let set = null;
  let asked = null;
  const load = async (viewer) => {
    const list = await readSet(base, fetchFn);
    if (!list?.models || !list.files) return;
    const options = { groups: ["models"], fetchFn };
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
    /** The step between a texture's preview and the whole file, or null without one. */
    half: async (path) => set?.files.read(halfPath(path)) ?? null,
    preview: async (path) => set?.previews.read(path) ?? null,
    /** The quality in use, whenever it is set. */
    async qualityIs(name, viewer) {
      if (name !== "ultra") return;
      asked ??= load(viewer);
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
    half: finer.half,
  };
}
