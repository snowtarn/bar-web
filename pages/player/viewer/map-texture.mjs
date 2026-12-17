// The map's colour for the terrain: the SMF file's minimap (1024x1024 BC1 with mips), decoded to
// RGBA on a device without BC; then, unless `ground` is off, the ground's textures (ground-textures.mjs).

import { readSmf } from "../../../renderer/ts/assets/dist/index.js";
import { retryWhileFailing } from "./ground-retry.mjs";
import { loadGround } from "./ground-textures.mjs";
import { fogColourOf } from "./map-atmosphere.mjs";
import { showMapColours } from "./page-shell.mjs";

// Reads mapinfo.lua without holding up the picture: its fog colour is the sky; the map's metal goes to `metal`.
function readMapinfo(viewer, smf, metal) {
  viewer
    .findAsset("mapinfo.lua")
    .catch(() => null)
    .then((bytes) => {
      const text = bytes ? new TextDecoder().decode(bytes) : null;
      viewer.setSky(fogColourOf(text));
      metal?.provide(smf, bytes);
    });
}

// Said in the console as well as in the result, since the engine page shows no result.
export function groundFailure(error, warn = console.warn) {
  warn(`[viewer] the map's ground textures were not loaded: ${error}`);
  return { error: `${error}` };
}

// Returns what it did, and the minimap's levels (kept out of the result). A failed ground is
// tried again later (ground-retry.mjs); `step(name)` hears each step (after-end.mjs setupStep).
export async function loadMapTexture(viewer, { bc, ground = true, metal = null, step = () => {} }) {
  const started = performance.now();
  const path = viewer.map.fileName;
  step("map: file");
  const bytes = await viewer.fetchAsset(path);
  const fetched = performance.now();
  const smf = readSmf(bytes);
  readMapinfo(viewer, smf, metal);
  const useBc = bc && viewer.supportsBc;
  showMapColours(viewer, smf.minimap, bc);
  const read = (p) => viewer.findAsset(p);
  const groundOptions = { bc: useBc, maxSize: viewer.maxTextureSize, step };
  const loaded = () => loadGround(viewer, smf, read, groundOptions).catch((e) => groundFailure(e));
  const result = { ground: ground ? await loaded() : { skipped: "ground=0" } };
  retryWhileFailing(
    () => Boolean(result.ground.error),
    async () => {
      result.ground = await loaded();
    },
  );
  return {
    ground: result.ground,
    levels: smf.minimap,
    path,
    bytes: bytes.length,
    format: useBc ? "bc1-rgba-unorm" : "rgba8unorm (decoded)",
    fetchMs: Math.round(fetched - started),
    totalMs: Math.round(performance.now() - started),
  };
}
