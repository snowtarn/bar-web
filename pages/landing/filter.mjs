// The landing page's search, filters and order, kept in the page's address:
//   q=TEXT                  map or player name, any part, any case
//   size=1v1|…|8v8|large|ffa  two even sides, two with over 16 players, or three sides or more
//   len=short|medium|long   under 15 min, 15 to 40 min, over 40 min
//   since=1|7|30            days back
//   tag=TAG,TAG             all of these tags (tools/replay/src/index/tags.ts, plus "t3")
//   sort=latest|best|…      default latest
//   all=1                   also replays without a recording, run with the engine

import { sizeLabel } from "../shared/watch-order.mjs";
import { number } from "./addresses.mjs";
import { searchTextOf } from "./orders.mjs";

export const LENGTHS = { short: "under 15 min", medium: "15 to 40 min", long: "over 40 min" };
// Ranges in the duration order's direction, longest first. null is open.
export const LENGTH_BOUNDS = {
  short: { from: 15 * 60 - 1, to: null },
  medium: { from: 40 * 60, to: 15 * 60 },
  long: { from: null, to: 40 * 60 + 1 },
};
export const SINCE = { 1: "last 24 hours", 7: "last 7 days", 30: "last 30 days" };
export const SIZES = {
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`${n}v${n}`, `${n}v${n}`])),
  large: "over 8v8",
  ffa: "free for all",
};
const LARGE_FROM = 17; // players
// Added where a tier 3 unit was built. The index counts tier 3 units only.
export const TIER_3_TAG = "t3";
export const SORTS = {
  latest: { label: "Newest", order: "played" },
  best: { label: "Best", hint: "Interesting games, recent first", order: "best" },
  oldest: { label: "Oldest", order: "played", reverse: true },
  long: { label: "Longest", order: "duration" },
  short: { label: "Shortest", order: "duration", reverse: true },
  players: { label: "Most players", order: "players" },
  action: { label: "Most action", hint: "Most damage per minute", order: "action" },
  map: { label: "Map A to Z", order: "map" },
  // Offered only where the counts were read (views.mjs).
  watched: { label: "Most watched", order: "best", watched: true },
};

export const DEFAULT_SORT = "watched";
// The order shown when the counts cannot be read, so that "Most watched" is not offered.
export const WITHOUT_COUNTS_SORT = "best";

export function offeredSorts(hasCounts) {
  return Object.fromEntries(Object.entries(SORTS).filter(([, sort]) => hasCounts || !sort.watched));
}

const DAY_MS = 86_400_000;
const FIELDS = ["q", "size", "len", "since", "tag", "sort"];
const MAX_TAGS = 8;
// A tag as the list's writer makes them.
const TAG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function tagList(text) {
  const tags = (text ?? "").split(",").filter((tag) => tag.length <= 32 && TAG.test(tag));
  return [...new Set(tags)].slice(0, MAX_TAGS);
}

export const tagText = (tags) => tags.join(",");

export const tagOf = (params) => tagText(tagList(params.get("tag")));

export function toggleTag(text, tag) {
  const tags = tagList(text);
  return tagText(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]);
}

export function readFilters(params) {
  const pick = (key, allowed) => {
    const value = params.get(key) ?? "";
    return allowed && !(value in allowed) ? "" : value;
  };
  return {
    q: (params.get("q") ?? "").trim(),
    size: pick("size", SIZES),
    len: pick("len", LENGTHS),
    since: pick("since", SINCE),
    tag: tagOf(params),
    sort: pick("sort", SORTS) || DEFAULT_SORT,
    all: params.get("all") === "1",
  };
}

// Defaults are left out, unrelated parameters kept.
export function writeFilters(params, filters) {
  const out = new URLSearchParams(params);
  for (const key of FIELDS) {
    const value = key === "sort" && filters.sort === DEFAULT_SORT ? "" : filters[key];
    if (value) out.set(key, value);
    else out.delete(key);
  }
  if (filters.all) out.set("all", "1");
  else out.delete("all");
  return out;
}

// Where a player's name on a card leads: filters cleared, order and `all` kept.
export function searchHref(text, here) {
  const url = new URL(here);
  const kept = readFilters(url.searchParams);
  const filters = {
    ...readFilters(new URLSearchParams()),
    q: text,
    sort: kept.sort,
    all: kept.all,
  };
  const params = writeFilters(url.searchParams, filters);
  params.delete("replay");
  url.search = `?${params}`;
  url.hash = "";
  return url.href;
}

// The list with `changes` to the filters of the address `here`, the others kept.
function changedHref(changes, here) {
  const url = new URL(here);
  const params = writeFilters(url.searchParams, { ...readFilters(url.searchParams), ...changes });
  params.delete("replay");
  url.search = params.size > 0 ? `?${params}` : "";
  url.hash = "";
  return url.href;
}

// Where a card's tag chip leads.
export const tagHref = (tag, here) => changedHref({ tag }, here);

const CHIP_CHOICES = Object.entries({ size: SIZES, len: LENGTHS, since: SINCE });

// What a tag that does not explain itself means, said on touch screens, which show no tooltip.
const TAG_NOTES = { [TIER_3_TAG]: ", a tier 3 unit was built" };

// The chosen tags, team size, length and age, each with the address of the list without it.
export function filterChips(filters, here) {
  const tags = tagList(filters.tag).map((tag) => ({
    text: tag,
    ...(TAG_NOTES[tag] && { note: TAG_NOTES[tag] }),
    href: changedHref({ tag: toggleTag(filters.tag, tag) }, here),
  }));
  const choices = CHIP_CHOICES.filter(([key]) => filters[key]).map(([key, labels]) => ({
    text: labels[filters[key]],
    href: changedHref({ [key]: "" }, here),
  }));
  return [...tags, ...choices];
}

// The filter panel's choices. The search text and the order are not among them.
const PANEL_DEFAULTS = {
  tag: "",
  size: "",
  len: "",
  since: "",
  all: false,
};

// "t3" is added since heads do not count it, and active tags the lists lack (an older address) stay.
export function tagChoices(tags, active) {
  const names = tags.map(([tag]) => tag);
  const all = names.includes(TIER_3_TAG) ? names : [...names, TIER_3_TAG];
  return [...all, ...tagList(active).filter((tag) => !all.includes(tag))];
}

// Each tag counts as one choice.
export function activeChoices(filters) {
  const others = Object.entries(PANEL_DEFAULTS).filter(([key]) => key !== "tag");
  const differing = others.filter(([key, value]) => filters[key] !== value).length;
  return differing + tagList(filters.tag).length;
}

export function clearChoices(filters) {
  return { ...filters, ...PANEL_DEFAULTS };
}

// "" for uneven sides, unless they are large.
export function sizeOf(teams) {
  if (teams.length >= 3) return "ffa";
  if (teams.flat().length >= LARGE_FROM) return "large";
  const label = sizeLabel(teams);
  return label in SIZES ? label : "";
}

// null for free for all and large games.
export function playersOf(size) {
  const n = /^(\d)v\1$/.exec(size)?.[1];
  return n ? 2 * Number(n) : null;
}

export const reachedTier3 = (measures) => measures?.tier3 > 0;

export function lengthClass(durationS) {
  if (durationS < 15 * 60) return "short";
  return durationS <= 40 * 60 ? "medium" : "long";
}

export function matches(entry, filters, nowMs) {
  if (!filters.all && !entry.enhanced) return false;
  if (filters.q && !searchTextOf(entry).includes(filters.q.toLowerCase())) return false;
  if (filters.size && sizeOf(entry.teams) !== filters.size) return false;
  if (!tagList(filters.tag).every((tag) => entry.tags?.includes(tag))) return false;
  if (filters.len && lengthClass(entry.durationS) !== filters.len) return false;
  if (filters.since && nowMs - Date.parse(entry.date) > Number(filters.since) * DAY_MS)
    return false;
  return true;
}

export const passesAll = (filters) =>
  !filters.q && ["size", "len", "since", "tag"].every((key) => !filters[key]);

// "At least" while a filtered view is still looking.
export function countLine({ shown, done, total, filtered }) {
  if (!filtered) return `${number(total)} replays`;
  return done
    ? `${number(shown)} of ${number(total)} replays`
    : `At least ${number(shown)} of ${number(total)} replays`;
}
