// Where a page that draws a dump without an engine (conformance, dump view)
// reads files from: the game's (package-files.mjs) and, with `mapfiles=P`, the
// map's (map-files.mjs), as the engine's file system would have both; and the
// ground's textures from the map's files (ground-textures.mjs), unless ground=0.

import { loadGround } from "../../../pages/player/viewer/ground-textures.mjs";
import { fogColourOf } from "../../../pages/player/viewer/map-atmosphere.mjs";
import { firstFound, mapFiles } from "../../../pages/player/viewer/map-files.mjs";
import { gameFiles } from "../../../pages/player/viewer/package-files.mjs";
import { phoneTextures, withVariants } from "../../../pages/player/viewer/phone-textures.mjs";
import { assetReader } from "../../../pages/player/watch/assets.mjs";
import { MINIMAP_SUFFIX, readKtx2, readSmf } from "../../../renderer/ts/assets/dist/index.js";

// {read: game files then map files, map: map files or null}; mapfiles: a URL path or null
export async function dumpSources({ content, game, mapfiles }) {
  const gameRead = await gameFiles(content, game);
  const map = mapfiles ? await mapFiles(mapfiles) : null;
  return { read: map ? firstFound(gameRead, map) : gameRead, map };
}

export async function dumpGround(
  viewer,
  map,
  { ground = true, phoneTiles = false, bc = viewer.supportsBc, specular = true } = {},
) {
  if (map)
    map("mapinfo.lua").then((bytes) =>
      viewer.setSky(fogColourOf(bytes && new TextDecoder().decode(bytes))),
    );
  if (!ground) return { skipped: "ground=0" };
  if (!map) return { skipped: "no map files (mapfiles=)" };
  const bytes = await map(viewer.map.fileName);
  if (!bytes) return { error: `${viewer.map.fileName} is not among the map's files` };
  const options = { bc, maxSize: viewer.maxTextureSize, phoneTiles, specular };
  return loadGround(viewer, readSmf(bytes), map, options);
}

// With textures=astc or etc2 and phone=URL (a recording's assets.json
// and phone-textures.json, and the store holding the variants): the textures
// the phone set has, in that format, in place of the originals.
export async function phoneSources(viewer, params, sources) {
  const path = params.get("textures");
  if (!path || path === "decode") return sources;
  const base = new URL(params.get("phone") ?? "/phone/", location.href).href;
  const list = await (await fetch(new URL("assets.json", base))).json();
  const size = params.get("texsize") ?? "full";
  const ground = { size: params.get("groundsize") ?? size };
  const phone = await phoneTextures(base, list, viewer.caps, { path, size, ground });
  if (phone.chosen.size === 0) throw new Error(`textures=${path}: no variant taken`);
  const read = withVariants(sources.read, phone, base, assetReader);
  const map = sources.map && withVariants(sources.map, phone, base, assetReader);
  const minimap = await read(`${viewer.map.fileName}${MINIMAP_SUFFIX}`);
  if (minimap) viewer.setMapTexture(readKtx2(minimap));
  const phoneTiles = [...phone.chosen.keys()].some((p) => p.endsWith(".smt"));
  return { ...sources, read, map, phoneTiles, phone: phone.summary };
}
