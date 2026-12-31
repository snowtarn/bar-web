import assert from "node:assert/strict";
import { test } from "node:test";
import { COLLECT_LIMIT, pagesInRange, planOf, rangesOf, searchPages } from "./list-plan.mjs";

// A head with one order's pages: their first fields and counts (the files do not matter here).
const pagesOf = (first, counts = first.map(() => 100)) => ({
  files: first.map((_, i) => `p${i}`),
  counts,
  first,
});

test("a range of a longest-first order: the pages that may hold it", () => {
  const pages = pagesOf([5000, 3000, 2000, 1200, 800, 400]);
  assert.deepEqual(pagesInRange("duration", pages, 2400, 900), [1, 2, 3]);
  assert.deepEqual(pagesInRange("duration", pages, null, 2401), [0, 1]);
  assert.deepEqual(pagesInRange("duration", pages, 899, null), [3, 4, 5]);
});

test("a range of an A-to-Z order, ties across pages included", () => {
  const pages = pagesOf(["Alpha", "Comet", "Comet", "Glade"]);
  assert.deepEqual(pagesInRange("map", pages, "Comet", "Comet"), [0, 1, 2]);
  assert.deepEqual(pagesInRange("map", pages, "Delta", "Delta"), [2]);
});

// A head whose orders all have `n` pages of 100.
function head(n) {
  const order = pagesOf(Array.from({ length: n }, (_, i) => n - i));
  const names = ["best", "uploaded", "played", "duration", "players", "action", "map"];
  return { orders: Object.fromEntries(names.map((name) => [name, order])) };
}

const BEST = { order: "best" };

test("without filters the chosen order is streamed whole", () => {
  assert.deepEqual(planOf(head(5), BEST, []), {
    kind: "stream",
    order: "best",
    pages: [0, 1, 2, 3, 4],
    entries: 500,
  });
});

test("a small range in another order is fetched and sorted here", () => {
  const plan = planOf(head(50), BEST, [{ order: "map", pages: [7, 8], entries: 200 }]);
  assert.deepEqual(plan, { kind: "collect", order: "map", pages: [7, 8], entries: 200 });
});

test("a range in the chosen order is streamed", () => {
  const plan = planOf(head(50), { order: "played" }, [
    { order: "played", pages: [0, 1, 2], entries: 300 },
  ]);
  assert.equal(plan.kind, "stream");
  assert.deepEqual(plan.pages, [0, 1, 2]);
});

test("a large range in another order is not fetched whole: the chosen order is scanned", () => {
  const wide = { order: "duration", pages: [], entries: COLLECT_LIMIT + 1 };
  assert.equal(planOf(head(50), BEST, [wide]).pages.length, 50);
});

test("a search's pages: those whose lines hold the text", () => {
  const h = { orders: { played: pagesOf([3, 2, 1], [2, 2, 2]) } };
  const text = ["glade\nalice", "glade\nbob", "comet\ncarol", "comet\ndave", "glade\nerin", "x"];
  assert.deepEqual(searchPages(h, text, "Glade"), [0, 2]);
  assert.deepEqual(searchPages(h, text, "carol"), [1]);
  assert.deepEqual(searchPages(h, text, "nobody"), []);
});

test("a two-sided team size is a range of the players order; free for all is not", () => {
  const h = head(4);
  h.orders.players = pagesOf([16, 8, 4, 2]);
  assert.deepEqual(rangesOf(h, { size: "2v2" }, 0), [
    { order: "players", pages: [1, 2], entries: 200 },
  ]);
  assert.deepEqual(rangesOf(h, { size: "ffa" }, 0), []);
});
