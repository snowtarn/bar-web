// What this browser keeps so that the end of a replay can offer the next one: the landing page's
// list from the replay a visitor opened on, and the replays opened so far.
//   an entry: {id, map, size: "8v8", durationS}

import { isReplayId } from "./replay-id.mjs";
import { remember, stored } from "./settings-store.mjs";

const LIST = "watch-order";
const OPENED = "opened";
const LIST_LENGTH = 50;
const OPENED_LENGTH = 300; // the newest

function storedArray(key, storage) {
  try {
    const value = JSON.parse(stored(key, storage));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

// "1v1", "8v8", "4v4v4v4"; "" when the players are not known.
export function sizeLabel(teams) {
  return teams.length === 0 ? "" : teams.map((t) => t.length).join("v");
}

export const summaryOf = ({ id, map, teams, durationS }) => ({
  id,
  map,
  size: sizeLabel(teams),
  durationS,
});

/** Keeps the recorded replays of `entries` (the list as shown) from replay `id` on. */
export function keepOrder(entries, id, storage) {
  const from = entries.slice(entries.findIndex((e) => e.id === id));
  const order = from.filter((e) => e.enhanced).slice(0, LIST_LENGTH);
  remember(LIST, JSON.stringify(order.map(summaryOf)), storage);
}

/** The replays after `id` in the list it was opened from; none when it was not. */
export function orderAfter(id, storage) {
  const order = storedArray(LIST, storage).filter((e) => isReplayId(e?.id));
  const at = order.findIndex((e) => e.id === id);
  return at < 0 ? [] : order.slice(at + 1);
}

export const openedReplays = (storage) => new Set(storedArray(OPENED, storage));

export function markOpened(id, storage) {
  const others = storedArray(OPENED, storage).filter((other) => other !== id);
  remember(OPENED, JSON.stringify([id, ...others].slice(0, OPENED_LENGTH)), storage);
}
