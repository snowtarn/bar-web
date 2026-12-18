// The engine build the engine page runs (ui/engine-support.mjs engineArch): the address's wasm=,
// else wasm64 where the browser has 64-bit memory. A battle watched live also runs on 32-bit where
// there is none (a phone's Safari); a replay stays on wasm64 (its whole game is simulated, which
// a large game's 32-bit memory may not hold).

import { archParam, engineArch } from "../../ui/engine-support.mjs";

export const watchesLive = (params) => params.get("net") === "parent";

// Without one the page would start the developer's local replay (browser-replay.sh's manifest.json), which a site's engine package lacks.
// engine package does not have.
export const asksForLink = (params, site) =>
  Boolean(site?.engine) && !params.has("replay") && !watchesLive(params);

// `device`: engineDevice's.
export function viewerArch(params, device) {
  return engineArch(archParam(params), device, watchesLive(params));
}
