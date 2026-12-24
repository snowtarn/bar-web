// The order of the models fetched in the background (prefetch.mjs) while the engine loads.
// needed-models.json is what a skirmish on two maps opened while loading; names are game
// paths, not hashes, so it holds across game versions (a missing name only costs a fetch).
// The candycane_ rockets are what BAR fires in December in place of the models so named.
import needed from "./needed-models.json" with { type: "json" };

const NEEDED = new Set(needed);

export const backgroundMode = (requested, live) => requested ?? (live ? "needed" : null);

export function backgroundPlan(mode, entries, wanted = NEEDED) {
  if (mode !== "needed") return entries;
  return [
    ...entries.filter((e) => wanted.has(e.name)),
    ...entries.filter((e) => !wanted.has(e.name)),
  ];
}
