// Fetches the paged replay lists (docs/pipeline.md): heads change, pages and search files never do.
// Every file a head names must pass shared/own-address.mjs. With several data sources the lists
// are merged and an id in two lists belongs to the first.

import { allowedAddress } from "../shared/own-address.mjs";
import { HttpError, isMissing } from "../ui/problems.mjs";
import { shownTag, usableEntries } from "./entries.mjs";
import { pagesInRange } from "./list-plan.mjs";
import { ORDER_NAMES, primaryOf } from "./orders.mjs";

export const LIST_FORMAT = "bar-replay-list";
export const LIST_VERSION = 1;

async function fetchJson(url, fetchFn, init) {
  const response = await fetchFn(url, init);
  if (!response.ok) throw new HttpError(url, response.status);
  return response.json();
}

// `reload` bypasses the cache after a page the head named was gone.
// Throws an HttpError, or an error marked wrongFormat.
export async function loadList(url, { fetchFn = fetch, reload = false } = {}) {
  const head = await fetchJson(url, fetchFn, reload ? { cache: "reload" } : undefined).catch(
    (error) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    },
  );
  if (head?.format !== LIST_FORMAT || head.version !== LIST_VERSION || !wellFormedHead(head))
    throw Object.assign(new Error(`${url} is not a replay list of version ${LIST_VERSION}`), {
      wrongFormat: true,
    });
  // A head written before the lists counted tags has none.
  const tags = Array.isArray(head.tags) ? head.tags.filter(isCount) : [];
  return { url, head: { ...head, maps: head.maps.filter(isCount), tags } };
}

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isString = (value) => typeof value === "string";
const isCount = (pair) => Array.isArray(pair) && isString(pair[0]) && isNumber(pair[1]);

// A failing source is left out while another loads. When none loads, the first error is thrown.
export async function loadLists(urls, options) {
  const settled = await Promise.allSettled(urls.map((url) => loadList(url, options)));
  const lists = settled.filter((s) => s.status === "fulfilled").map((s) => s.value);
  if (lists.length === 0) throw settled[0].reason;
  return lists;
}

// Gives each list after the first the ids of the lists before it as `repeats`, and how many of
// them it holds as `repeated`. Reads every list but the last whole, which is fine since the first
// source is dev's own and small.
export async function withRepeats(lists, fetchPage) {
  const seen = new Map();
  for (const [at, list] of lists.entries()) {
    if (at > 0) {
      list.repeats = new Set(seen.keys());
      list.repeated = await repeatedIn(list, seen, fetchPage);
    }
    if (at < lists.length - 1)
      for (const entry of await entriesOf(list, fetchPage)) seen.set(entry.id, entry);
  }
  return lists;
}

async function entriesIn(list, files, fetchPage) {
  const pages = await Promise.all(files.map((file) => fetchPage(list, file).catch(() => [])));
  return pages.flat();
}

const entriesOf = (list, fetchPage) => entriesIn(list, list.head.orders.uploaded.files, fetchPage);

// How many of `seen` (id -> entry) the list holds, from the pages of its games' times alone.
async function repeatedIn(list, seen, fetchPage) {
  const { played } = list.head.orders;
  const times = [...seen.values()].map((entry) => primaryOf("played", entry));
  const pages = new Set(times.flatMap((time) => pagesInRange("played", played, time, time)));
  const files = [...pages].map((page) => played.files[page]);
  const entries = await entriesIn(list, files, fetchPage);
  return entries.filter((entry) => seen.has(entry.id)).length;
}

function wellFormedPages(pages) {
  const { files, counts, first } = pages ?? {};
  return (
    Array.isArray(files) &&
    files.every(isString) &&
    Array.isArray(counts) &&
    counts.every(isNumber) &&
    Array.isArray(first) &&
    first.every((v) => isNumber(v) || isString(v)) &&
    files.length === counts.length &&
    files.length === first.length
  );
}

// A malformed map or tag count is only left out of the choices, not fatal.
function wellFormedHead(head) {
  return (
    isNumber(head.count) &&
    isString(head.search) &&
    Array.isArray(head.maps) &&
    ORDER_NAMES.every((order) => wellFormedPages(head.orders?.[order]))
  );
}

// Throws an AddressRefused. `site` is shared/page-addresses.mjs pagesOf.
function listFile(list, file, site) {
  return allowedAddress(file, list.url, {
    origins: site.origins,
    shape: "json",
    what: "a list file",
  });
}

// (list, file) => what `read` makes of the file, fetched once. A failure is fetched again next time.
function fileFetcher(site, fetchFn, read) {
  const files = new Map();
  return (list, file) => {
    const url = listFile(list, file, site);
    if (!files.has(url)) {
      const content = fetchJson(url, fetchFn).then((body) => read(body, list));
      files.set(url, content);
      content.catch(() => files.delete(url));
    }
    return files.get(url);
  };
}

export const pageFetcher = (site, fetchFn = fetch) =>
  fileFetcher(site, fetchFn, (page, list) => usableEntries(page?.replays, site, list.url));

// (list, id) => the replay's entry, from its details file beside the list. Null when the file is
// gone or carries no usable entry.
export function entryFetcher(site, fetchFn = fetch) {
  const entryOf = (details, list) => usableEntries([details?.entry], site, list.url)[0] ?? null;
  const fetchFile = fileFetcher(site, fetchFn, entryOf);
  return (list, id) =>
    fetchFile(list, `${id}.json`).catch((error) => {
      if (isMissing(error)) return null;
      throw error;
    });
}

// The search file is fetched on the list's first search.
export async function withSearchText(list, site, fetchFn = fetch) {
  if (list.searchText) return list;
  const { text } = await fetchJson(listFile(list, list.head.search, site), fetchFn);
  list.searchText = Array.isArray(text) ? text.map((line) => String(line)) : [];
  return list;
}

// A replay in more than one source counts once.
export const countOf = (lists) =>
  lists.reduce((n, list) => n + list.head.count - (list.repeated ?? 0), 0);

function countsOf(lists, field) {
  const counts = new Map();
  for (const { head } of lists)
    for (const [name, count] of head[field]) counts.set(name, (counts.get(name) ?? 0) + count);
  return [...counts];
}

export const tagsOf = (lists) =>
  countsOf(lists, "tags")
    .filter(([name]) => shownTag(name))
    .sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
