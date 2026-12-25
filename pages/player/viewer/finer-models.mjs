// Models finer than the game's own, for the Ultra quality: read from the site's folder of them once
// Ultra is on, level by level as units are seen near enough (renderer/ts/scene level-loader.ts).
// Nothing is asked for before. A site that has none answers with a 404 or a page (a login's, say),
// one that has them switched off with an empty list:
// then every unit is drawn as the game's own model. A list that could not be read for now is asked
// for again by retryLost() (read-again.mjs). The site's build never holds them.

import {
  halfPath,
  levelPath,
  MODEL_SET,
  readLevel,
} from "../../../renderer/ts/assets/dist/index.js";
import { assetReader, previewReader } from "../watch/assets.mjs";

const SERVER_ERROR = 500;

// The list of what there is; null where there is none. Fails when it cannot be read for now.
async function readSet(base, fetchFn) {
  const response = await fetchFn(`${base}${MODEL_SET}`);
  if (response.status >= SERVER_ERROR) throw new Error(`${MODEL_SET}: HTTP ${response.status}`);
  if (!response.ok || /html/i.test(response.headers.get("content-type") ?? "")) return null;
  return parsed(await response.text());
}

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** `base`: the folder (shared/finer-models.mjs finerModelsAt). */
export function finerModels(fetchFn, base) {
  let set = null;
  let asked = null;
  let lost = null; // asks again for a list that could not be read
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
  const ask = (viewer) => {
    lost = null;
    asked = load(viewer).catch(() => {
      lost = () => ask(viewer);
    });
    return asked;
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
      await (asked ?? ask(viewer));
    },
    async retryLost() {
      await lost?.();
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
