// The paged replay list (docs/pipeline.md, "The paged index"): what the landing page
// reads instead of one whole index. A small head (format bar-replay-list), which changes,
// names for each order (orders.mjs) its pages in turn, with each page's count and the
// first field of its first entry; the pages, which never change, hold the entries
// themselves. Pages are cut where the content says (a page ends after an entry whose id
// hashes to a chosen value, within a minimum and a maximum size), not by position, so
// one replay more or less changes the page it falls in and seldom a neighbour: the rest
// keep their names. A search file holds each replay's searchable text in the "played"
// order, so a hit's page in that order is known from the counts. Pure: no files.
import {
  compareIn,
  ORDER_NAMES,
  type Orderable,
  type OrderName,
  primaryOf,
  searchTextOf,
} from "../../../../pages/landing/orders.mjs";
import { sha256Hex } from "../common/hash.ts";

export const LIST_FORMAT = "bar-replay-list";
export const LIST_VERSION = 1;
/** Where the pages and search files are, under replays/. */
export const PAGES_DIR = "pages/";

/** A page ends at `max` entries, or from `min` on after an entry whose id hashes to 0 modulo `spread`. */
export interface PageSizes {
  min: number;
  spread: number;
  max: number;
}

export const PAGE_SIZES: PageSizes = { min: 32, spread: 64, max: 256 };

export interface ListEntry extends Orderable {
  id: string;
  map: string;
  teams: string[][];
  /** Its tags (tags.ts). */
  tags?: string[];
}

/** An order's pages: their files (from replays/), entry counts and first entries' first fields. */
export interface OrderPages {
  files: string[];
  counts: number[];
  first: (number | string)[];
}

export interface ListHead {
  format: string;
  version: number;
  generated: string;
  count: number;
  orders: Record<OrderName, OrderPages>;
  /** Each map's name and how many replays it has, by name. */
  maps: [string, number][];
  /** Each tag and how many replays have it, most first, then by name. */
  tags: [string, number][];
  /** The search file (from replays/): {text: [...]}, one line per replay in the "played" order. */
  search: string;
}

export interface BuiltList {
  head: ListHead;
  /** The pages and the search file, by path from replays/. */
  files: Map<string, Uint8Array>;
}

export interface ListOptions {
  sizes?: PageSizes;
  /** Added to the names of new files: a writer's own, so that a name is never used twice. */
  salt?: string;
  /** The head this one replaces: a file whose bytes it already names keeps its name. */
  previous?: ListHead | null;
}

const encode = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value)}\n`);
const hashOf = (body: Uint8Array) => sha256Hex(body).slice(0, 16);

// FNV-1a: a cheap, stable hash of an id, for the page cuts.
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Whether a page of `length` entries ends after the entry `id`. */
export function endsPage(id: string, length: number, s: PageSizes): boolean {
  if (length >= s.max) return true;
  return length >= s.min && fnv1a(id) % s.spread === 0;
}

/** `sorted` cut into pages. */
export function cutPages<T extends { id: string }>(sorted: T[], s: PageSizes = PAGE_SIZES): T[][] {
  const pages: T[][] = [];
  let page: T[] = [];
  for (const entry of sorted) {
    page.push(entry);
    if (endsPage(entry.id, page.length, s)) {
      pages.push(page);
      page = [];
    }
  }
  if (page.length > 0) pages.push(page);
  return pages;
}

// The files a head names, by the hash in their names.
function namesOf(head: ListHead | null | undefined): Map<string, string> {
  const files = head ? filesOf(head) : [];
  return new Map(files.map((file) => [file.slice(PAGES_DIR.length, PAGES_DIR.length + 16), file]));
}

/** Every file a head names. */
export function filesOf(head: ListHead): string[] {
  return [...Object.values(head.orders).flatMap((o) => o.files), head.search];
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// How often each of `values` occurs.
function countsOf(values: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts];
}

const mapCounts = (entries: ListEntry[]) =>
  countsOf(entries.map((e) => e.map)).sort(([a], [b]) => byName(a, b));

const tagCounts = (entries: ListEntry[]) =>
  countsOf(entries.flatMap((e) => e.tags ?? [])).sort(([a, m], [b, n]) => n - m || byName(a, b));

/** The paged list of `entries`: its head and its files. */
export function buildList(entries: ListEntry[], generated: string, o: ListOptions = {}): BuiltList {
  const known = namesOf(o.previous);
  const files = new Map<string, Uint8Array>();
  const add = (value: unknown) => {
    const body = encode(value);
    const hash = hashOf(body);
    const name = known.get(hash) ?? `${PAGES_DIR}${hash}${o.salt ? `-${o.salt}` : ""}.json`;
    files.set(name, body);
    return name;
  };
  const orderPages = (order: OrderName): OrderPages => {
    const pages = cutPages([...entries].sort(compareIn(order)), o.sizes);
    return {
      files: pages.map((replays) => add({ replays })),
      counts: pages.map((p) => p.length),
      first: pages.map((p) => primaryOf(order, p[0] as ListEntry)),
    };
  };
  const orders = Object.fromEntries(ORDER_NAMES.map((order) => [order, orderPages(order)]));
  const played = [...entries].sort(compareIn("played"));
  const search = add({ text: played.map(searchTextOf) });
  const head: ListHead = {
    format: LIST_FORMAT,
    version: LIST_VERSION,
    generated,
    count: entries.length,
    orders: orders as Record<OrderName, OrderPages>,
    maps: mapCounts(entries),
    tags: tagCounts(entries),
    search,
  };
  return { head, files };
}

export const encodeHead = (head: ListHead) => encode(head);
