// The replay to watch after this one: the next of the list the visitor came from, else a good
// recent one of the same kind. One this browser has opened before is passed over.

import { withStart } from "../../shared/curated-starts.mjs";
import { allowedAddress } from "../../shared/own-address.mjs";
import { pagesOf, watchHref } from "../../shared/page-addresses.mjs";
import { isReplayId } from "../../shared/replay-id.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { sparesLink } from "../../shared/spare-link.mjs";
import { openedReplays, orderAfter, sizeLabel, summaryOf } from "../../shared/watch-order.mjs";
import { fetchRecording } from "./early-fetch.mjs";
import { readLinkAddresses } from "./link-addresses.mjs";

const SMALL_TEAM = 4; // the most players on a side of a small game

/** "duel", "small", "large" or "ffa", by a size such as "8v8". */
export function kindOf(size) {
  const sides = size.split("v").map(Number);
  if (sides.length > 2) return "ffa";
  const most = Math.max(...sides);
  if (most === 1) return "duel";
  return most <= SMALL_TEAM ? "small" : "large";
}

/** The first of the same size, else of the same kind, else the first. */
export function mostAlike(entries, size) {
  const kind = kindOf(size);
  return (
    entries.find((e) => e.size === size) ??
    entries.find((e) => kindOf(e.size) === kind) ??
    entries[0] ??
    null
  );
}

// The players of a details file ({name, allyTeam}), as a size.
export function sizeOfPlayers(players = []) {
  const sides = new Map();
  for (const { name, allyTeam } of players)
    sides.set(allyTeam, [...(sides.get(allyTeam) ?? []), name]);
  return sizeLabel([...sides.values()]);
}

async function readJson(url, fetchFn) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

// The first page of a list's "Best" order (landing/orders.mjs): interesting games, recent first.
async function bestOf(list, { origins }, fetchFn) {
  try {
    const head = await readJson(list, fetchFn);
    const rule = { origins, shape: "json", what: "a list file" };
    const page = await readJson(allowedAddress(head.orders.best.files[0], list, rule), fetchFn);
    return page.replays.filter((e) => e.enhanced && isReplayId(e.id)).map(summaryOf);
  } catch {
    return []; // the end card goes without
  }
}

async function goodRecent(pages, fetchFn) {
  return (await Promise.all(pages.lists.map((list) => bestOf(list, pages, fetchFn)))).flat();
}

/** The next replay, {id, map, size, durationS, href}, or null. `current`: {id, players}. */
export async function nextReplay(current, here, { fetchFn = fetch, storage } = {}) {
  const pages = pagesOf(new URLSearchParams(), here, await readSite(here, fetchFn));
  const opened = openedReplays(storage).add(current.id);
  const fresh = (entries) => entries.filter((e) => !opened.has(e.id));
  const next =
    fresh(orderAfter(current.id, storage))[0] ??
    mostAlike(fresh(await goodRecent(pages, fetchFn)), sizeOfPlayers(current.players));
  return next && { ...next, href: withStart(watchHref(next.id, pages), next.id) };
}

/** Fetches the first files of the replay at `href` into the browser's cache, about half a MB. */
export async function fetchAhead(href, { fetchFn = fetch } = {}) {
  if (sparesLink()) return;
  const addresses = await readLinkAddresses(href, fetchFn).catch(() => null);
  const fetchLow = (url, options) => fetchFn(url, { ...options, priority: "low" });
  if (addresses) await fetchRecording(addresses, new URL(href).searchParams, { fetchFn: fetchLow });
}
