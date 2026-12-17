// A developer entry point: a live 1v1 against SimpleAI on the game and map of the given replay,
// whose content the page already knows how to load. player/skirmish/ has its own fixed setup.

import { mapName } from "../data/demo.mjs";
import { FIXED_SETUP, startScriptOf } from "../skirmish/setup.mjs";

export function gameType(script) {
  const found = /^\s*gametype\s*=\s*([^;]*);/im.exec(script);
  if (!found) throw new Error("no gametype in the replay's start script");
  return found[1].trim();
}

export function skirmishSetup(replayScript) {
  return { game: gameType(replayScript), map: mapName(replayScript) };
}

export function skirmishScript({ game, map }) {
  return startScriptOf({ ...FIXED_SETUP, game, map: { name: map, fileName: "" } });
}

// mounts: {mount: [{name, data}]}.
export function demoBlob(mounts, demoFile) {
  for (const [mount, blobs] of Object.entries(mounts)) {
    const found = blobs.find((b) => `${mount}/${b.name}` === demoFile);
    if (found) return found.data;
  }
  return null;
}
