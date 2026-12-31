// Which pages of a paged list a view reads, planned from the head alone
// (docs/interface-guide.md, "The replay list"). The smallest candidate range wins.

import { LENGTH_BOUNDS, playersOf } from "./filter.mjs";
import { comparePrimary } from "./orders.mjs";

// The most entries fetched to be sorted here rather than streamed in the chosen order.
export const COLLECT_LIMIT = 2_000;

const DAY_S = 86_400;

// Pages that may hold a first field between `from` and `to`. Either bound may be null for open.
export function pagesInRange(order, pages, from, to) {
  const { first } = pages;
  const before = (a, b) => comparePrimary(order, a, b) <= 0;
  return first
    .map((_, i) => i)
    .filter((i) => {
      const startsInTime = to === null || before(first[i], to);
      const next = first[i + 1];
      const endsAfter = from === null || next === undefined || before(from, next);
      return startsInTime && endsAfter;
    });
}

const allPages = (pages) => pages.counts.map((_, i) => i);
const sizeOf = (pages, indexes) => indexes.reduce((n, i) => n + pages.counts[i], 0);

function candidate(head, order, indexes) {
  return { order, pages: indexes, entries: sizeOf(head.orders[order], indexes) };
}

export function rangesOf(head, filters, nowMs) {
  const out = [];
  if (filters.since) {
    const cutoff = nowMs / 1000 - Number(filters.since) * DAY_S;
    out.push(candidate(head, "played", pagesInRange("played", head.orders.played, null, cutoff)));
  }
  const players = playersOf(filters.size ?? "");
  if (players !== null)
    out.push(
      candidate(head, "players", pagesInRange("players", head.orders.players, players, players)),
    );
  if (filters.len) {
    const { from, to } = LENGTH_BOUNDS[filters.len];
    out.push(candidate(head, "duration", pagesInRange("duration", head.orders.duration, from, to)));
  }
  return out;
}

// `text` is the search file, one line per entry in game-time order.
export function searchPages(head, text, q) {
  const needle = q.toLowerCase();
  const pages = new Set();
  let page = 0;
  let end = head.orders.played.counts[0] ?? 0;
  text.forEach((line, i) => {
    while (i >= end && page < head.orders.played.counts.length - 1) {
      page++;
      end += head.orders.played.counts[page];
    }
    if (line.includes(needle)) pages.add(page);
  });
  return [...pages];
}

// "stream" reads in the chosen order and filters as it goes. "collect" fetches whole and sorts here.
export function planOf(head, sort, candidates) {
  const pages = head.orders[sort.order];
  const all = { kind: "stream", ...candidate(head, sort.order, allPages(pages)) };
  if (candidates.length === 0) return all;
  const smallest = candidates.reduce((a, b) => (b.entries < a.entries ? b : a));
  if (smallest.order === sort.order) return { kind: "stream", ...smallest };
  if (smallest.entries <= COLLECT_LIMIT) return { kind: "collect", ...smallest };
  const own = candidates.find((c) => c.order === sort.order);
  return own ? { kind: "stream", ...own } : all;
}
