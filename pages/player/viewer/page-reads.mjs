// How the page reads the game's files (docs/engine-port.md, "The page's reads").

import { patiently } from "../data/patient-read.mjs";
import { gameFileReader } from "../replay/game-files.mjs";
import { previewName } from "../replay/game-previews.mjs";
import { firstFound } from "./map-files.mjs";

const MODEL_FILES_AT_ONCE = 8;

// The page reads game files itself where the worker offers them: the engine would wait for
// each download on its simulation thread (game-files.mjs). The rest goes through the engine.
// `readModel`: for the model loader, whose files do not wait behind the panels' many pictures;
// `preview`: a texture's small copy, or null (game-previews.mjs); `atOnce`: how many files the
// model loader may ask for at a time (the engine answers one).
export function pageReads(viewer, gameFiles) {
  const engineRead = (path) => viewer.findAsset(path);
  if (!gameFiles) return { read: engineRead, readModel: engineRead, stats: null, atOnce: 1 };
  const files = gameFileReader(gameFiles);
  const read = (path, options) => patiently(() => files.read(path, options));
  const readModel = (path) => patiently(() => files.readNow(path));
  const preview = (path) => files.readNow(previewName(path)).catch(() => null);
  return {
    read: firstFound(read, engineRead),
    readModel: firstFound(readModel, engineRead),
    preview,
    stats: files.stats,
    atOnce: MODEL_FILES_AT_ONCE,
  };
}
