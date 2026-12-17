// Fetches the paged replay lists (docs/pipeline.md): heads change, pages and search files never do.
// Every file a head names must pass shared/own-address.mjs. With several data sources the lists
// are merged and an id in two lists belongs to the first.

import { allowedAddress } from "../shared/own-address.mjs";
import { HttpError } from "../ui/problems.mjs";
import { shownTag, usableEntries } from "./entries.mjs";
import { ORDER_NAMES } from "./orders.mjs";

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

// Gives each list after the first the ids of the lists before it as `repeats`. Reads every list
// but the last whole, which is fine since the first source is dev's own and small.
export async function withRepeats(lists, fetchPage) {
  const seen = new Set();
  for (const [at, list] of lists.entries()) {
    if (at > 0) list.repeats = new Set(seen);
    if (at < lists.length - 1) for (const id of await idsOf(list, fetchPage)) seen.add(id);
  }
  return lists;
}

async function idsOf(list, fetchPage) {
  const { files } = list.head.orders.uploaded;
  const pages = await Promise.all(files.map((file) => fetchPage(list, file).catch(() => [])));
  return pages.flat().map((entry) => entry.id);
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

export function pageFetcher(site, fetchFn = fetch) {
  const pages = new Map();
  return (list, file) => {
    const url = listFile(list, file, site);
    if (!pages.has(url)) {
      const entries = fetchJson(url, fetchFn).then((page) =>
        usableEntries(page?.replays, site, list.url),
      );
      pages.set(url, entries);
      entries.catch(() => pages.delete(url)); // retried next time
    }
    return pages.get(url);
  };
}

// The search file is fetched on the list's first search.
export async function withSearchText(list, site, fetchFn = fetch) {
  if (list.searchText) return list;
  const { text } = await fetchJson(listFile(list, list.head.search, site), fetchFn);
  list.searchText = Array.isArray(text) ? text.map((line) => String(line)) : [];
  return list;
}

export const countOf = (lists) => lists.reduce((n, list) => n + list.head.count, 0);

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
