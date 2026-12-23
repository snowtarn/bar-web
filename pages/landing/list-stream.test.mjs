import assert from "node:assert/strict";
import { test } from "node:test";
import { buildList } from "../../tools/replay/src/index/list.ts";
import { madeUpEntries } from "../../tools/replay/src/index/made-up-entries.ts";
import { matches, readFilters, SORTS } from "./filter.mjs";
import { countOf, withRepeats } from "./list-source.mjs";
import { compareShown, takeUpTo, viewStream } from "./list-stream.mjs";

const NOW = Date.parse("2026-11-28T00:00:00Z");
const RECORDED = madeUpEntries(10_000, 1);
const ENGINE = madeUpEntries(600, 2).map((e) => ({ ...e, enhanced: false, interest: 0 }));

// A list as the page holds it, its pages served from memory; `fetched` counts the pages asked for.
function listOf(entries) {
  const built = buildList(entries, "x");
  const decode = (body) => JSON.parse(new TextDecoder().decode(body));
  const text = decode(built.files.get(built.head.search)).text;
  return { head: built.head, searchText: text, files: built.files, decode };
}

const LISTS = { recorded: listOf(RECORDED), engine: listOf(ENGINE) };

function fetcher() {
  const fetched = [];
  const fetchPage = async (list, file) => {
    fetched.push(file);
    return list.decode(list.files.get(file)).replays;
  };
  return { fetched, fetchPage };
}

const filters = (over = {}) => ({ ...readFilters(new URLSearchParams()), ...over });

// What the view must show: every entry the filters pass, in the order shown.
function expected(entries, f, sortName) {
  const all = f.all ? [...entries, ...ENGINE] : entries;
  return all
    .filter((e) => matches(e, { ...f, all: true }, NOW))
    .sort(compareShown(SORTS[sortName]))
    .map((e) => e.id);
}

async function view(f, sortName, n = Number.POSITIVE_INFINITY) {
  const { fetched, fetchPage } = fetcher();
  const lists = f.all ? [LISTS.recorded, LISTS.engine] : [LISTS.recorded];
  const stream = viewStream(lists, f, SORTS[sortName], NOW, fetchPage);
  const ids = (await takeUpTo(stream, n)).map((e) => e.id);
  return { ids, fetched, stream };
}

const PLAYER = RECORDED[3]?.teams[0]?.[0] ?? "";
const MAP = RECORDED[5]?.map ?? "";

const CASES = [
  [{}, "best"],
  [{}, "oldest"],
  [{ len: "short" }, "map"],
  [{ len: "long" }, "long"],
  [{ since: "30" }, "latest"],
  [{ since: "7" }, "players"],
  [{ q: MAP }, "latest"],
  [{ q: MAP, len: "medium" }, "short"],
  [{ q: PLAYER }, "best"],
  [{ q: "map 1" }, "action"],
  [{ all: true }, "latest"],
  [{ all: true, q: MAP }, "map"],
];

for (const [over, sortName] of CASES)
  test(`every replay the filters pass, in order: ${JSON.stringify(over)} by ${sortName}`, async () => {
    const f = filters(over);
    const { ids } = await view(f, sortName);
    assert.deepEqual(ids, expected(RECORDED, f, sortName));
  });

test("the first screen of the default view reads one page", async () => {
  const { ids, fetched } = await view(filters(), "best", 24);
  assert.equal(ids.length, 24);
  assert.equal(fetched.length, 1);
});

test("a search reads the pages its hits are on", async () => {
  const { ids, fetched } = await view(filters({ q: PLAYER }), "latest");
  assert.ok(ids.length > 0);
  assert.ok(fetched.length <= ids.length, `${fetched.length} pages for ${ids.length} hits`);
});

test("the last week, newest first, stops at the week's end", async () => {
  const { fetched } = await view(filters({ since: "7" }), "latest");
  assert.ok(fetched.length <= 3, `${fetched.length} pages`);
});

test("a stream says how much it has looked at and how much there is", async () => {
  const { stream } = await view(filters({ q: "nobody plays here" }), "best");
  assert.equal(stream.looked, 0);
  const wide = await view(filters({ len: "short" }), "best", 10);
  assert.ok(wide.stream.looked > 0 && wide.stream.looked <= wide.stream.total);
});

// "Most watched" over the 10,000 replays: more than a collected lead holds.
async function watchedView(counts, n) {
  const { fetchPage } = fetcher();
  const sort = { ...SORTS.watched, counts };
  const stream = viewStream([LISTS.recorded], filters(), sort, NOW, fetchPage);
  return (await takeUpTo(stream, n)).map((e) => e.id);
}

test("most watched: the counted replays of the first pages lead by count, then the best", async () => {
  const best = (await view(filters(), "best", 60)).ids;
  const counts = new Map([
    [best[7], 40],
    [best[3], 90],
    [best[20], 5],
  ]);
  const ids = await watchedView(counts, 60);
  assert.deepEqual(ids.slice(0, 3), [best[3], best[7], best[20]]);
  assert.deepEqual(ids.slice(3), best.filter((id) => !counts.has(id)).slice(0, 57));
});

test("most watched over the whole list ends with every replay once", async () => {
  const ids = await watchedView(new Map(), Number.POSITIVE_INFINITY);
  assert.equal(new Set(ids).size, RECORDED.length);
});

// Two data sources' lists: the second has its own replays and copies of some of the first's.
const DEV = madeUpEntries(300, 3);
const COPIES = DEV.slice(0, 40).map((e) => ({ ...e, map: "the later source's copy" }));
const DATA = [...madeUpEntries(500, 4), ...COPIES];

const sourceLists = (fetchPage) => withRepeats([listOf(DEV), listOf(DATA)], fetchPage);

test("a replay in both sources counts once", async () => {
  const lists = await sourceLists(fetcher().fetchPage);
  assert.equal(countOf(lists), DEV.length + DATA.length - COPIES.length);
});

async function sourcesView(sortName) {
  const { fetchPage } = fetcher();
  const lists = await sourceLists(fetchPage);
  const stream = viewStream(lists, filters(), SORTS[sortName], NOW, fetchPage);
  return takeUpTo(stream, Number.POSITIVE_INFINITY);
}

for (const sortName of ["latest", "best", "map"])
  test(`the sources' lists shown merged by ${sortName}, a replay in both from the first`, async () => {
    const shown = await sourcesView(sortName);
    const once = [...DEV, ...DATA.slice(0, 500)];
    const want = once
      .filter((e) => matches(e, { ...filters(), all: true }, NOW))
      .sort(compareShown(SORTS[sortName]));
    assert.deepEqual(
      shown.map((e) => e.id),
      want.map((e) => e.id),
    );
    assert.ok(shown.every((e) => e.map !== "the later source's copy"));
  });
