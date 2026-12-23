// A recorded replay found by its id without the list, from its details file replays/<id>.json
// (tools/replay/src/index/entry.ts). Its addresses must pass the site's rule as an index
// entry's do.

import { addressesAllowed, entryAt } from "./page-addresses.mjs";
import { isReplayId } from "./replay-id.mjs";

// Addresses relative to the details file. `listed` is the replay's entry in the list, unchecked;
// a details file written before it carried one has none.
export function recordedOf(details) {
  const ahead = details?.ahead ?? [];
  const manifest = ahead.find((f) => f.kind === "recording" && f.url.endsWith("/manifest.json"));
  if (!manifest) return null;
  const minimap = ahead.find((f) => f.kind === "assets" && f.url.endsWith(".minimap.br"));
  return {
    id: details.id,
    enhanced: true,
    rec: manifest.url.slice(0, -"manifest.json".length),
    ...(minimap ? { minimap: minimap.url } : {}),
    fileName: details.fileName ?? null,
    players: (details.teams ?? []).map(({ name, allyTeam }) => ({ name, allyTeam })),
    out: outOf(details.events),
    ...(details.entry ? { listed: details.entry } : {}),
  };
}

// The ally teams that were eliminated in the game.
const outOf = (events = []) =>
  events.filter((e) => e.kind === "ally-eliminated").map((e) => e.allyTeam);

// Null when no source has it or its details name a refused address. The first data source that
// has the details gives them, one that lacks them or fails leaves it to the next.
export async function findRecorded(id, pages, fetchFn = fetch, { query = "" } = {}) {
  if (!isReplayId(id)) return null; // an id from storage or a link names no other file
  for (const list of pages.lists ?? [pages.list]) {
    const entry = await recordedAt(new URL(`${id}.json${query}`, list).href, fetchFn);
    if (entry) return addressesAllowed(entry, pages) ? entry : null;
  }
  return null;
}

// A data host's edge keeps the answer that a file is missing for a while, so a replay that is
// converted on demand is asked for only once the site's Worker says it is there, and then under
// an address nobody can have asked before.
const JUST_READY = { query: "?ready" };

/**
 * findRecorded on a site that converts replays on demand. `conversion`: what the Worker says of
 * the first data source (shared/conversions.mjs), null when it said nothing.
 */
export function findConverted(id, pages, conversion, fetchFn = fetch) {
  if (conversion === null) return findRecorded(id, pages, fetchFn);
  if (conversion.state === "ready") return findRecorded(id, pages, fetchFn, JUST_READY);
  return findRecorded(id, withoutFirstSource(pages), fetchFn);
}

/** The pages' addresses without the site's own data source, which is known to lack a replay. */
export const withoutFirstSource = (pages) => ({ ...pages, lists: (pages.lists ?? []).slice(1) });

async function recordedAt(url, fetchFn) {
  try {
    const response = await fetchFn(url);
    const entry = response.ok ? recordedOf(await response.json()) : null;
    return entry ? { ...entryAt(entry, url), from: url } : null;
  } catch {
    return null;
  }
}

// A replay the engine index mirrors (replays/engine.json: its replay file, game and map are on
// the site's data hosts), by its id; null when no index has it or none answers.
export async function findMirrored(id, pages, fetchFn = fetch) {
  if (!isReplayId(id)) return null;
  for (const index of pages.engineIndexes ?? [pages.engineIndex]) {
    const entry = await mirroredAt(index, id, fetchFn);
    if (entry) return entry;
  }
  return null;
}

async function mirroredAt(url, id, fetchFn) {
  try {
    const response = await fetchFn(url);
    const replays = response.ok ? (await response.json()).replays : [];
    return (replays ?? []).find((entry) => entry.id === id) ?? null;
  } catch {
    return null;
  }
}
