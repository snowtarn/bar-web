// What a page's address asks the replay page and the viewer to play.
//   replay=L     a BAR replay link or id; empty: ask for a link; absent: the manifest's replay
//   source=S     where the content comes from (source-param.mjs)
//   index=URL    look the replay up in an engine index instead of the replay API
//   frames=N     play only the first N frames and check sync up to there
//   net=parent   a live game handed over by the parent online page (spectate/handover.mjs)
//   play=1       with net=parent: the engine is a player, not a spectator

import { allowedAddress, ownOrigin } from "../../shared/own-address.mjs";
import { handedGame, withContentOrigin, workerHandover } from "../spectate/handover.mjs";
import { waitForFolder } from "./folder-pick.mjs";
import { sourceFromParams } from "./source-param.mjs";
import { workersFromParams } from "./workers.mjs";

function askForLink(form, status, params) {
  form.hidden = false;
  status.textContent = "paste a BAR replay link";
  form.onsubmit = (event) => {
    event.preventDefault();
    params.set("replay", form.elements.replay.value);
    location.search = params.toString();
  };
}

function framesFromParams(params) {
  const text = params.get("frames");
  if (text === null) return undefined;
  const frames = Number(text);
  if (!Number.isInteger(frames) || frames < 1)
    throw new Error(`frames=${text} is not a whole number from 1`);
  return frames;
}

// Resolved to whole addresses (shared/own-address.mjs) so the worker, at another address,
// reads them as the page does. Throws an AddressRefused.
export function requestAddresses(params, source, { here, origins, index, indexFallbacks = [] }) {
  const at = (value, key, shape) =>
    allowedAddress(value, here, { origins, shape, what: `${key}=` });
  const store = (address) => at(address, "content", "any").replace(/\/$/, "");
  const base = source.kind === "http" ? store(source.base) : null;
  const fallbacks = source.fallbacks?.map(store);
  return {
    source: base ? { ...source, base, ...(fallbacks ? { fallbacks } : {}) } : source,
    ...(params.has("index") || index
      ? { index: at(params.get("index") ?? index, "index", "json") }
      : {}),
    ...(!params.has("index") && index && indexFallbacks.length > 0
      ? { indexFallbacks: indexFallbacks.map((other) => at(other, "index", "json")) }
      : {}),
    ...(params.has("api") ? { api: at(params.get("api"), "api", "directory") } : {}),
  };
}

// The live store has the game's own files, the site's stores beside them the packs and the smaller copies of textures.
function liveStores(handed, content, fallbacks = []) {
  if (!handed?.content) return { content, fallbacks };
  return { content: handed.content, fallbacks: [content, ...fallbacks].filter(Boolean) };
}

function spectateRequest(common, params, { here, origins, content, fallbacks }) {
  const linked = sourceFromParams(params, content, fallbacks);
  const { source } = requestAddresses(params, linked, { here, origins });
  return { ...common, source, ...(params.get("play") === "1" ? { play: true } : {}) };
}

// The worker's request, or null when the page waits for a link to be pasted.
export async function replayRequest(
  params,
  elements,
  {
    here = globalThis.location?.href,
    origins = ownOrigin(here),
    content,
    index,
    indexFallbacks,
    fallbacks,
  } = {},
) {
  const replay = params.get("replay");
  const workers = workersFromParams(params);
  const frames = framesFromParams(params);
  const handed = handedGame(params);
  const spectate = handed?.socket;
  const common = {
    origins,
    ...(workers === undefined ? {} : { workers }),
    ...(frames === undefined ? {} : { frames }),
    ...(spectate === undefined ? {} : { spectate }),
    ...(handed ? { handover: workerHandover(handed) } : {}),
  };
  if (replay === null)
    return spectate === undefined
      ? common
      : spectateRequest(common, params, {
          here,
          origins: withContentOrigin(origins, handed),
          ...liveStores(handed, content, fallbacks),
        });
  if (replay === "") {
    askForLink(elements.form, elements.status, params);
    return null;
  }
  const linked = sourceFromParams(params, content, fallbacks);
  const { source, ...addresses } = requestAddresses(params, linked, {
    here,
    origins,
    index,
    indexFallbacks,
  });
  if (source.kind === "folder")
    Object.assign(
      source,
      await waitForFolder({
        button: elements.pick,
        input: elements.pickFiles,
        target: elements.target ?? globalThis.document?.body,
        status: elements.status,
        picker: elements.picker,
      }),
    );
  return { replay, source, ...common, ...addresses };
}
