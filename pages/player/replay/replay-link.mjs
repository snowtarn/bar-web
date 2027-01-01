// From a BAR replay link to its record: BAR's public replay API, or our engine index
// (replays/engine.json) so that a mirrored replay needs nothing from BAR's servers.

import { replayId } from "../../shared/replay-id.mjs";
import { lineFetch } from "./line-fetch.mjs";

export const REPLAY_API = "https://api.bar-rts.com/replays/";

export function replayInfo(answer) {
  const info = {
    id: answer.id,
    fileName: answer.fileName,
    engineVersion: answer.engineVersion,
    gameVersion: answer.gameVersion,
    map: { name: answer.Map?.scriptName, fileName: answer.Map?.fileName },
  };
  const missing = ["fileName", "engineVersion", "gameVersion"].filter((k) => !info[k]);
  if (!info.map.name || !info.map.fileName) missing.push("Map");
  if (missing.length > 0)
    throw new Error(`replay ${answer.id}: no ${missing.join(", ")} in the API's answer`);
  return info;
}

// `api`: a test points it at a recorded answer on the dev server.
export async function fetchReplayInfo(id, fetchFn = fetch, api = REPLAY_API) {
  const response = await fetchFn(`${api}${id}`);
  if (response.status === 404) throw new Error(`BAR's replay API does not know replay ${id}`);
  if (!response.ok) throw new Error(`BAR's replay API: HTTP ${response.status} for ${id}`);
  return replayInfo(await response.json());
}

export function indexInfo(entry) {
  const missing = ["demo", "engine", "gameVersion", "map", "mapFile"].filter((k) => !entry[k]);
  if (missing.length > 0)
    throw new Error(`replay ${entry.id}: no ${missing.join(", ")} in the engine index`);
  return {
    id: entry.id,
    fileName: entry.demo.replace(/^demos\//, ""),
    engineVersion: entry.engine,
    gameVersion: entry.gameVersion,
    map: { name: entry.map, fileName: entry.mapFile },
    ...(entry.thumb ? { thumb: entry.thumb } : {}),
    ...(entry.teams ? { teams: entry.teams } : {}),
  };
}

async function indexedEntry(id, index, fetchFn) {
  const response = await fetchFn(index);
  if (!response.ok) throw new Error(`the engine index: HTTP ${response.status}`);
  return (await response.json()).replays?.find((r) => r.id === id) ?? null;
}

// A replay no engine index lists (only mirrored replays play on the engine page).
export class NotListed extends Error {}

// The details with their thumbnail's address made whole.
const wholeThumb = (info, index) =>
  info.thumb ? { ...info, thumb: new URL(info.thumb, index).href } : info;

// The details from the engine index at `index`, else from the first of `others` that lists it.
// A failing index is passed over while a later one lists the replay.
async function fetchIndexedInfo(id, index, fetchFn = fetch, others = []) {
  let failure = null;
  for (const at of [index, ...others]) {
    const entry = await indexedEntry(id, at, fetchFn).catch((error) => {
      failure ??= error;
      return null;
    });
    if (entry) return wholeThumb(indexInfo(entry), at);
  }
  throw failure ?? new NotListed(`the engine index does not list replay ${id}`);
}

// The details of the replay a request names (player/replay/entry.mjs): request.info, else the
// engine index (request.index, request.indexFallbacks), else BAR's replay API (request.api).
export async function requestInfo(request, fetchFn = lineFetch()) {
  if (request.info) return request.info;
  const id = replayId(request.replay);
  return request.index
    ? fetchIndexedInfo(id, request.index, fetchFn, request.indexFallbacks)
    : fetchReplayInfo(id, fetchFn, request.api);
}

// Null when this page can play the replay, otherwise the reason it cannot.
export function engineMismatch(info, engineVersion) {
  if (info.engineVersion === engineVersion) return null;
  return `replay ${info.id} was recorded with engine ${info.engineVersion}; this page has engine ${engineVersion}, and a replay plays only on the engine version that recorded it`;
}
