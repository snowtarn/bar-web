// Replacement files over the game's (renderer-page.sh dump-view --overlay): a file the overlay
// has is read from it, every other one from `read`. `used` lists the paths it answered.

import { firstFound, mapFiles } from "../../../pages/player/viewer/map-files.mjs";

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
