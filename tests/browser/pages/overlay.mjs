// Replacement files over the game's (renderer-page.sh dump-view --overlay): a file the overlay
// has is read from it, every other one from `read`. `used` lists the paths it answered. The
// overlay's folder levels/ (tools/model-levels) holds levels of detail of the game's models.

import { firstFound, mapFiles } from "../../../pages/player/viewer/map-files.mjs";
import { readLevel } from "../../../renderer/ts/assets/dist/index.js";

export async function withOverlay(base, read, fetchFn = fetch) {
  const overlay = await mapFiles(base, fetchFn);
  const used = new Set();
  const replacement = async (path) => {
    const bytes = await overlay(path);
    if (bytes) used.add(path.toLowerCase());
    return bytes;
  };
  return { read: firstFound(replacement, read), used };
}

// The levels of detail in the overlay, for ModelAssets.levels (undefined: it has none).
export async function overlayLevels(base, fetchFn = fetch) {
  const overlay = await mapFiles(base, fetchFn);
  const index = await overlay("levels/index.json");
  if (!index) return undefined;
  return {
    index: JSON.parse(new TextDecoder().decode(index)),
    fetch: ({ file }) => overlay(`levels/${file}`),
    parse: readLevel,
  };
}
