// The previews of a game's large textures (renderer/ts/assets previews.ts), for a page that plays
// the game: files of the content store as the game's own, fetched and kept by the same helper
// (game-files.mjs) under names of their own. The host has them for the textures that published
// replays use. The page cannot know a texture's stored size, so its unpacked size decides, and
// large ones only: a preview that is not there costs a request.

import { previewPath } from "../../../renderer/ts/assets/dist/previews.js";
import { poolPath } from "../data/rapid.mjs";

const MIN_UNPACKED = 2 ** 22; // 2048 texels a side, with an alpha channel

// The name a texture's preview is read by.
export const previewName = (path) => `preview/${path.toLowerCase()}`;

// Normal maps have none: the replays are drawn without.
const hasPreview = ({ name, size }) =>
  size >= MIN_UNPACKED && /^unittextures\/[^/]*(?<!_normal)\.dds$/i.test(name);

// Map(name -> {path, stamp}), of parseSdp's files.
export const previewEntries = (sdpFiles) =>
  new Map(
    sdpFiles
      .filter(hasPreview)
      .map(({ name, md5 }) => [
        previewName(name),
        { path: previewPath(poolPath(md5)), stamp: md5 },
      ]),
  );
