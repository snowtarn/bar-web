// Checks index entries once on load: shape (tools/replay/src/index/entry.ts) and addresses
// (shared/page-addresses.mjs). A bad entry is left out, so it cannot blank the list or put a
// foreign link on it.

import { addressesAllowed, entryAt } from "../shared/page-addresses.mjs";
import { reachedTier3, TIER_3_TAG } from "./filter.mjs";

const isString = (value) => typeof value === "string";
const isText = (value) => isString(value) && value !== "";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isTeams = (teams) =>
  Array.isArray(teams) && teams.every((t) => Array.isArray(t) && t.every(isString));
const optional = (value, check) => value === undefined || check(value);
const isLevels = (levels) => Array.isArray(levels) && levels.every(isNumber);
const isTags = (tags) => Array.isArray(tags) && tags.every(isText);

export function wellFormed(entry) {
  return (
    isText(entry?.id) &&
    isString(entry.map) &&
    (entry.date === null || isString(entry.date)) &&
    isNumber(entry.durationS) &&
    isTeams(entry.teams) &&
    optional(entry.game, isString) &&
    optional(entry.activity, isLevels) &&
    optional(entry.tags, isTags) &&
    (!entry.enhanced || isText(entry.rec))
  );
}

// Size tags (tools/replay/src/index/game-size.ts) are hidden: the player filter and the card's "8v8" say it.
const SIZE_TAGS = new Set(["1v1", "small", "large"]);

export const shownTag = (tag) => !SIZE_TAGS.has(tag);

// "t3" is not an index tag. It is read from the entry's measures.
export function withPageTags(entry) {
  const tags = entry.tags?.filter(shownTag);
  if (!reachedTier3(entry.measures)) return tags ? { ...entry, tags } : entry;
  return { ...entry, tags: [...(tags ?? []), TIER_3_TAG] };
}

// Addresses are resolved against `base`, the list the entries came from.
export function usableEntries(entries, pages, base = pages.list) {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter(wellFormed)
    .map((e) => entryAt(e, base))
    .filter((e) => addressesAllowed(e, pages))
    .map(withPageTags);
}
