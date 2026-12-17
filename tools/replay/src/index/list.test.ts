import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareIn,
  ORDER_NAMES,
  primaryOf,
  searchTextOf,
} from "../../../../pages/landing/orders.mjs";
import { buildList, cutPages, filesOf, type ListEntry, PAGE_SIZES } from "./list.ts";
import { madeUpEntries } from "./made-up-entries.ts";

const MANY = madeUpEntries(10_000);
const BUILT = buildList(MANY, "2026-12-01T00:00:00Z");

const decode = (body: Uint8Array | undefined) => JSON.parse(new TextDecoder().decode(body));
const pageOf = (built: typeof BUILT, file: string) => decode(built.files.get(file)).replays;

// The files of `after` that `before` did not have.
const newFiles = (before: typeof BUILT, after: typeof BUILT) =>
  filesOf(after.head).filter((f) => !before.files.has(f));

test("each order's pages, read in turn, are every entry in that order", () => {
  for (const order of ORDER_NAMES) {
    const read = BUILT.head.orders[order].files.flatMap((f) => pageOf(BUILT, f));
    const sorted = [...MANY].sort(compareIn(order));
    assert.deepEqual(
      read.map((e: ListEntry) => e.id),
      sorted.map((e) => e.id),
      order,
    );
  }
});

test("the head counts each page and keeps its first entry's first field", () => {
  const { files, counts, first } = BUILT.head.orders.duration;
  files.forEach((file, i) => {
    const page = pageOf(BUILT, file);
    assert.equal(page.length, counts[i]);
    assert.equal(first[i], primaryOf("duration", page[0]));
  });
  assert.equal(BUILT.head.count, 10_000);
});

test("pages stay within their sizes, the last one excepted", () => {
  const pages = cutPages(MANY);
  for (const page of pages.slice(0, -1)) {
    assert.ok(page.length >= PAGE_SIZES.min && page.length <= PAGE_SIZES.max, `${page.length}`);
  }
  assert.ok(pages.length > 60 && pages.length < 160, `${pages.length} pages`);
});

test("one replay more changes a page or two in each order, not the others", () => {
  const more = buildList([...MANY, ...madeUpEntries(1, 99)], "x", { previous: BUILT.head });
  const changed = newFiles(BUILT, more);
  assert.ok(changed.length <= 2 * ORDER_NAMES.length + 1, `${changed.length} new files`);
  assert.ok(changed.includes(more.head.search));
});

test("one replay withdrawn changes as little", () => {
  const fewer = buildList(MANY.slice(1), "x", { previous: BUILT.head });
  assert.ok(newFiles(BUILT, fewer).length <= 2 * ORDER_NAMES.length + 1);
});

test("the same entries give the same files, in any order of input", () => {
  const again = buildList([...MANY].reverse(), "2026-12-01T00:00:00Z");
  assert.deepEqual(again.head, BUILT.head);
});

test("a salt names new files only; files the previous head names keep their names", () => {
  const salted = buildList([...MANY, ...madeUpEntries(1, 5)], "x", {
    previous: BUILT.head,
    salt: "w1",
  });
  const fresh = newFiles(BUILT, salted);
  assert.ok(fresh.every((f) => f.endsWith("-w1.json")));
  assert.ok(
    filesOf(salted.head)
      .filter((f) => !fresh.includes(f))
      .every((f) => BUILT.files.has(f)),
  );
});

test("the search file has each replay's text in the played order", () => {
  const text = decode(BUILT.files.get(BUILT.head.search)).text;
  const played = BUILT.head.orders.played.files.flatMap((f) => pageOf(BUILT, f));
  assert.deepEqual(text, played.map(searchTextOf));
});

test("the head lists each map with its count", () => {
  const counted = BUILT.head.maps.reduce((n, [, count]) => n + count, 0);
  assert.equal(counted, 10_000);
  const names = BUILT.head.maps.map(([name]) => name);
  assert.deepEqual(names, [...names].sort());
});

test("the head lists each tag with its count, most first", () => {
  const entries = [
    { ...MANY[0], tags: ["knockout", "1v1"] },
    { ...MANY[1], tags: ["1v1"] },
    { ...MANY[2], tags: ["fight-night"] },
    { ...MANY[3] },
  ];
  assert.deepEqual(buildList(entries, "").head.tags, [
    ["1v1", 2],
    ["fight-night", 1],
    ["knockout", 1],
  ]);
});

test("an empty list has a head and no pages", () => {
  const empty = buildList([], "");
  assert.equal(empty.head.count, 0);
  assert.deepEqual(empty.head.orders.best.files, []);
  assert.equal(empty.files.size, 1); // the search file
});
