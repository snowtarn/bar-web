// A view of the paged replay lists as one stream of entries in the chosen order, each list read
// as list-plan.mjs plans and the lists merged.

import { matches } from "./filter.mjs";
import { COLLECT_LIMIT, planOf, rangesOf, searchPages } from "./list-plan.mjs";
import { compareIn } from "./orders.mjs";
import { compareWatched } from "./views.mjs";

// The cards a view adds at a time.
export const LIST_STEP = 24;
// Pages fetched at once, the lists of a view together.
const AT_ONCE = 4;
// The replays a long list's "Most watched" fetches one by one, as many as scrolling alone shows.
export const WATCHED_MOST = 5 * LIST_STEP;

// `counts` makes it "Most watched" (views.mjs).
/** @param {{order: string, reverse?: boolean, counts?: Map<string, number>}} sort */
export function compareShown({ order, reverse, counts }) {
  const compare = compareIn(order);
  const shown = reverse ? (a, b) => compare(b, a) : compare;
  return counts ? compareWatched(counts, shown) : shown;
}

class BufferedStream {
  async take() {
    const entry = await this.peek();
    this.buffer.shift();
    return entry;
  }
}

class PagesStream extends BufferedStream {
  constructor({ list, order, indexes, keep, atOnce, fetchPage }) {
    super();
    const pages = list.head.orders[order];
    this.files = indexes.map((i) => pages.files[i]);
    this.total = indexes.reduce((n, i) => n + pages.counts[i], 0);
    this.looked = 0;
    Object.assign(this, { list, keep, atOnce, fetchPage });
  }

  fetchPages(files) {
    return Promise.all(files.map((file) => this.fetchPage(this.list, file)));
  }
}

class PageStream extends PagesStream {
  constructor({ reverse, ...rest }) {
    super(rest);
    if (reverse) this.files.reverse();
    Object.assign(this, { reverse, buffer: [], next: 0, kept: 0 });
  }

  // As many pages as the next cards take, judged by what the pages read so far kept.
  get wanted() {
    if (this.next === 0) return 1;
    const keptPerPage = this.kept / this.next;
    return Math.min(this.atOnce, Math.ceil(LIST_STEP / keptPerPage));
  }

  async readOn() {
    const files = this.files.slice(this.next, this.next + this.wanted);
    const pages = await this.fetchPages(files);
    this.next += files.length;
    this.looked += pages.flat().length;
    this.buffer = pages.flatMap((page) => this.keptOf(page));
    this.kept += this.buffer.length;
  }

  keptOf(page) {
    const kept = page.filter(this.keep);
    return this.reverse ? kept.reverse() : kept;
  }

  async peek() {
    while (this.buffer.length === 0 && this.next < this.files.length) await this.readOn();
    return this.buffer[0] ?? null;
  }
}

class CollectedStream extends PagesStream {
  constructor({ compare, ...rest }) {
    super(rest);
    Object.assign(this, { compare, buffer: null });
  }

  async collect() {
    const all = [];
    for (let at = 0; at < this.files.length; at += this.atOnce)
      all.push(...(await this.fetchPages(this.files.slice(at, at + this.atOnce))).flat());
    this.looked = all.length;
    return all.filter(this.keep).sort(this.compare);
  }

  async peek() {
    this.buffer ??= await this.collect();
    return this.buffer[0] ?? null;
  }
}

// The most watched replays by id, each from its details file, LIST_STEP at a time. `shown` gets the
// ids it gives. It adds nothing to the counts of replays looked at, which are the pages'.
class WatchedStream extends BufferedStream {
  constructor({ list, counts, compare, keep, shown, fetchEntry }) {
    super();
    const ids = mostWatched(counts).filter((id) => !list.repeats?.has(id));
    Object.assign(this, { list, ids, compare, keep, shown, fetchEntry });
    Object.assign(this, { buffer: [], next: 0, total: 0, looked: 0 });
  }

  async readOn() {
    const ids = this.ids.slice(this.next, this.next + LIST_STEP);
    const entries = await anyOf(ids.map((id) => this.fetchEntry(this.list, id)));
    this.next += ids.length;
    this.buffer = entries.filter((entry) => entry && this.keep(entry)).sort(this.compare);
    for (const { id } of this.buffer) this.shown.add(id);
  }

  async peek() {
    while (this.buffer.length === 0 && this.next < this.ids.length) await this.readOn();
    return this.buffer[0] ?? null;
  }
}

const mostWatched = (counts) =>
  [...counts]
    .sort(([, a], [, b]) => b - a)
    .slice(0, WATCHED_MOST)
    .map(([id]) => id);

// What came, without those that failed. When all failed, the first one's error.
async function anyOf(promises) {
  const settled = await Promise.allSettled(promises);
  const came = settled.filter((s) => s.status === "fulfilled").map((s) => s.value);
  if (came.length === 0 && settled.length > 0) throw settled[0].reason;
  return came;
}

class Streams {
  constructor(streams) {
    this.streams = streams;
  }

  get total() {
    return this.streams.reduce((n, s) => n + s.total, 0);
  }

  get looked() {
    return this.streams.reduce((n, s) => n + s.looked, 0);
  }
}

class MergedStream extends Streams {
  constructor(streams, compare) {
    super(streams);
    this.compare = compare;
  }

  async pick() {
    const heads = await Promise.all(this.streams.map((s) => s.peek()));
    let at = -1;
    heads.forEach((entry, i) => {
      if (entry && (at < 0 || this.compare(entry, heads[at]) < 0)) at = i;
    });
    return { at, entry: heads[at] ?? null };
  }

  async peek() {
    return (await this.pick()).entry;
  }

  async take() {
    const { at } = await this.pick();
    return at < 0 ? null : this.streams[at].take();
  }
}

class ChainStream extends Streams {
  async peek() {
    for (const stream of this.streams) {
      const entry = await stream.peek();
      if (entry) return entry;
    }
    return null;
  }

  async take() {
    for (const stream of this.streams) {
      if (await stream.peek()) return stream.take();
    }
    return null;
  }
}

export async function takeUpTo(stream, n) {
  const out = [];
  while (out.length < n) {
    const entry = await stream.take();
    if (!entry) break;
    out.push(entry);
  }
  return out;
}

function candidatesOf(list, filters, nowMs) {
  const out = rangesOf(list.head, filters, nowMs);
  if (filters.q && list.searchText) {
    const pages = searchPages(list.head, list.searchText, filters.q);
    const counts = list.head.orders.played.counts;
    out.push({ order: "played", pages, entries: pages.reduce((n, i) => n + counts[i], 0) });
  }
  return out;
}

// "Most watched" over a list too large to fetch whole, whose replays have details files: the most watched replays, then the others in
// the "best" order. One whose details are gone, or did not come, has its place among the others.
function watchedStream(common, sort, fetchEntry) {
  const shown = new Set();
  const compare = compareShown(sort);
  const others = (entry) => !shown.has(entry.id) && common.keep(entry);
  return new ChainStream([
    new WatchedStream({ ...common, counts: sort.counts, compare, shown, fetchEntry }),
    new PageStream({ ...common, keep: others, reverse: false }),
  ]);
}

function listStream(list, filters, sort, nowMs, { atOnce, fetchPage, fetchEntry }) {
  const plan = planOf(list.head, sort, candidatesOf(list, filters, nowMs));
  // entries another source shows already are left out (list-source.mjs withRepeats)
  const keep = (entry) =>
    !list.repeats?.has(entry.id) && matches(entry, { ...filters, all: true }, nowMs);
  const common = { list, order: plan.order, indexes: plan.pages, keep, atOnce, fetchPage };
  const small = plan.entries <= COLLECT_LIMIT;
  if (plan.kind === "collect" || (sort.counts && small))
    return new CollectedStream({ ...common, compare: compareShown(sort) });
  if (sort.counts && !list.withoutDetails) return watchedStream(common, sort, fetchEntry);
  return new PageStream({ ...common, reverse: Boolean(sort.reverse) });
}

// `fetchers`: list-source.mjs pageFetcher as `fetchPage`, entryFetcher as `fetchEntry`.
export function viewStream(lists, filters, sort, nowMs, fetchers) {
  const atOnce = Math.max(1, Math.floor(AT_ONCE / lists.length));
  const streams = lists.map((list) =>
    listStream(list, filters, sort, nowMs, { ...fetchers, atOnce }),
  );
  return streams.length === 1 ? streams[0] : new MergedStream(streams, compareShown(sort));
}
