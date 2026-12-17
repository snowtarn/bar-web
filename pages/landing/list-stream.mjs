// A view of the paged replay lists as one stream of entries in the chosen order, each list read
// as list-plan.mjs plans and the lists merged.

import { matches } from "./filter.mjs";
import { COLLECT_LIMIT, planOf, rangesOf, searchPages } from "./list-plan.mjs";
import { compareIn } from "./orders.mjs";
import { compareWatched } from "./views.mjs";

// Pages fetched at once when a plan fetches them whole.
const AT_ONCE = 4;

// `counts` makes it "Most watched" (views.mjs).
/** @param {{order: string, reverse?: boolean, counts?: Map<string, number>}} sort */
export function compareShown({ order, reverse, counts }) {
  const compare = compareIn(order);
  const shown = reverse ? (a, b) => compare(b, a) : compare;
  return counts ? compareWatched(counts, shown) : shown;
}

class PagesStream {
  constructor({ list, order, indexes, keep, fetchPage }) {
    const pages = list.head.orders[order];
    this.files = indexes.map((i) => pages.files[i]);
    this.total = indexes.reduce((n, i) => n + pages.counts[i], 0);
    this.looked = 0;
    Object.assign(this, { list, keep, fetchPage });
  }

  async take() {
    const entry = await this.peek();
    this.buffer.shift();
    return entry;
  }
}

class PageStream extends PagesStream {
  constructor({ reverse, ...rest }) {
    super(rest);
    if (reverse) this.files.reverse();
    Object.assign(this, { reverse, buffer: [], next: 0 });
  }

  async peek() {
    while (this.buffer.length === 0 && this.next < this.files.length) {
      const entries = await this.fetchPage(this.list, this.files[this.next++]);
      this.looked += entries.length;
      const kept = entries.filter(this.keep);
      this.buffer = this.reverse ? kept.reverse() : kept;
    }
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
    for (let at = 0; at < this.files.length; at += AT_ONCE) {
      const batch = this.files.slice(at, at + AT_ONCE);
      for (const entries of await Promise.all(batch.map((f) => this.fetchPage(this.list, f))))
        all.push(...entries);
    }
    this.looked = all.length;
    return all.filter(this.keep).sort(this.compare);
  }

  async peek() {
    this.buffer ??= await this.collect();
    return this.buffer[0] ?? null;
  }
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

function splitAtLimit(list, plan) {
  const counts = list.head.orders[plan.order].counts;
  let entries = 0;
  const at = plan.pages.findIndex((page) => {
    entries += counts[page];
    return entries > COLLECT_LIMIT;
  });
  return at < 0 ? [plan.pages, []] : [plan.pages.slice(0, at), plan.pages.slice(at)];
}

// "Most watched" over a list too large to fetch whole: the first best-order pages, where views
// are likely, are sorted by views, then the rest follow as they come.
function watchedStream(list, plan, common, sort) {
  const [lead, rest] = splitAtLimit(list, plan);
  const collected = new CollectedStream({
    ...common,
    indexes: lead,
    compare: compareShown(sort),
  });
  if (rest.length === 0) return collected;
  return new ChainStream([collected, new PageStream({ ...common, indexes: rest, reverse: false })]);
}

function listStream(list, filters, sort, nowMs, fetchPage) {
  const plan = planOf(list.head, sort, candidatesOf(list, filters, nowMs));
  // entries another source shows already are left out (list-source.mjs withRepeats)
  const keep = (entry) =>
    !list.repeats?.has(entry.id) && matches(entry, { ...filters, all: true }, nowMs);
  const common = { list, order: plan.order, indexes: plan.pages, keep, fetchPage };
  if (plan.kind === "collect")
    return new CollectedStream({ ...common, compare: compareShown(sort) });
  if (sort.counts) return watchedStream(list, plan, common, sort);
  return new PageStream({ ...common, reverse: Boolean(sort.reverse) });
}

export function viewStream(lists, filters, sort, nowMs, fetchPage) {
  const streams = lists.map((list) => listStream(list, filters, sort, nowMs, fetchPage));
  return streams.length === 1 ? streams[0] : new MergedStream(streams, compareShown(sort));
}
