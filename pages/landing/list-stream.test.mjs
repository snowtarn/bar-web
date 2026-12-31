import assert from "node:assert/strict";
import { test } from "node:test";
import { buildList } from "../../tools/replay/src/index/list.ts";
import { madeUpEntries } from "../../tools/replay/src/index/made-up-entries.ts";
import { matches, readFilters, SORTS } from "./filter.mjs";
import { countOf, withRepeats } from "./list-source.mjs";
import { compareShown, takeUpTo, viewStream, WATCHED_MOST } from "./list-stream.mjs";

const NOW = Date.parse("2026-11-28T00:00:00Z");
const RECORDED = madeUpEntries(10_000, 1);
const withoutRecording = (e) => ({ ...e, enhanced: false, interest: 0 });
const ENGINE = madeUpEntries(600, 2).map(withoutRecording);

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
  const stream = viewStream(lists, f, SORTS[sortName], NOW, { fetchPage });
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

// "Most watched" over a list too long to fetch whole: `gone` have no details, `failing` cannot be read.
function watchedStream(counts, { over = {}, gone = [], failing = [] } = {}) {
  const { fetched, fetchPage } = fetcher();
  const asked = [];
  const fetchEntry = async (_list, id) => {
    asked.push(id);
    if (failing.includes(id)) throw new Error("no answer");
    return gone.includes(id) ? null : RECORDED.find((e) => e.id === id);
  };
  const sort = { ...SORTS.watched, counts: new Map(counts) };
  const lists = [LISTS.recorded];
  const stream = viewStream(lists, filters(over), sort, NOW, { fetchPage, fetchEntry });
  const ids = async (n) => (await takeUpTo(stream, n)).map((e) => e.id);
  return { asked, fetched, ids };
}

const bestIds = async () => (await view(filters(), "best")).ids;

test("most watched: the counted replays by count, wherever they are, then the best", async () => {
  const best = await bestIds();
  const [first, second, third] = [best[9_990], best[3], best[5_000]];
  const { ids, fetched } = watchedStream([
    [third, 5],
    [first, 90],
    [second, 40],
  ]);
  const others = best.filter((id) => ![first, second, third].includes(id));
  assert.deepEqual(await ids(60), [first, second, third, ...others.slice(0, 57)]);
  assert.equal(fetched.length, 1);
});

test("most watched: a replay that is gone is passed over", async () => {
  const best = await bestIds();
  const counts = [
    ["gone", 90],
    [best[700], 40],
  ];
  const { ids } = watchedStream(counts, { gone: ["gone"] });
  assert.deepEqual(await ids(3), [best[700], best[0], best[1]]);
});

test("most watched: a replay whose details fail has its place among the others", async () => {
  const best = await bestIds();
  const counts = [
    [best[1], 90],
    [best[700], 40],
  ];
  const { ids } = watchedStream(counts, { failing: [best[1]] });
  assert.deepEqual(await ids(3), [best[700], best[0], best[1]]);
});

test("most watched: when no details can be read the view fails and can be tried again", async () => {
  const best = await bestIds();
  const failing = [best[700]];
  const { ids } = watchedStream([[best[700], 40]], { failing });
  await assert.rejects(ids(1), /no answer/);
  failing.pop();
  assert.deepEqual(await ids(1), [best[700]]);
});

test("most watched: details are read a screen at a time and never more than the limit", async () => {
  const counts = RECORDED.slice(0, 1_000).map((e, i) => [e.id, 1_000 - i]);
  const { ids, asked } = watchedStream(counts);
  await ids(24);
  assert.equal(asked.length, 24);
  await ids(Number.POSITIVE_INFINITY);
  assert.equal(asked.length, WATCHED_MOST);
});

test("most watched: the filters hold for the watched replays too", async () => {
  const over = { len: "long" };
  const counted = RECORDED.slice(0, 50);
  const passing = counted.filter((e) => matches(e, filters(over), NOW));
  assert.ok(passing.length > 0 && passing.length < counted.length);
  const { ids, asked } = watchedStream(
    counted.map((e, i) => [e.id, 50 - i]),
    { over },
  );
  assert.deepEqual(
    await ids(passing.length),
    passing.map((e) => e.id),
  );
  assert.ok(asked.length > 0);
});

test("most watched over the whole list ends with every replay once", async () => {
  const counts = RECORDED.slice(0, 300).map((e) => [e.id, 1]);
  const ids = await watchedStream(counts).ids(Number.POSITIVE_INFINITY);
  assert.equal(ids.length, RECORDED.length);
  assert.equal(new Set(ids).size, RECORDED.length);
});

test("most watched: a long list without details beside it gives no replay of the first again", async () => {
  const [recorded, engine] = [
    RECORDED.slice(0, 600),
    madeUpEntries(3_000, 5).map(withoutRecording),
  ];
  const lists = [listOf(recorded), { ...listOf(engine), withoutDetails: true }];
  const counts = new Map(recorded.slice(0, 20).map((e, i) => [e.id, 20 - i]));
  const { fetchPage } = fetcher();
  const fetchEntry = async (_list, id) => recorded.find((e) => e.id === id);
  const sort = { ...SORTS.watched, counts };
  const stream = viewStream(lists, filters({ all: true }), sort, NOW, { fetchPage, fetchEntry });
  const ids = (await takeUpTo(stream, Number.POSITIVE_INFINITY)).map((e) => e.id);
  assert.deepEqual(ids.slice(0, 20), [...counts.keys()]);
  assert.equal(ids.length, recorded.length + engine.length);
  assert.equal(new Set(ids).size, ids.length);
});

// The most pages asked for at the same time, and how many in all, while a view gives `n` cards.
async function pagesAsked(lists, f, n) {
  const { fetchPage } = fetcher();
  const seen = { running: 0, most: 0, all: 0 };
  const counting = async (list, file) => {
    seen.all++;
    seen.most = Math.max(seen.most, ++seen.running);
    await new Promise((resolve) => setImmediate(resolve));
    seen.running--;
    return fetchPage(list, file);
  };
  const stream = viewStream(lists, f, SORTS.best, NOW, { fetchPage: counting });
  await takeUpTo(stream, n);
  return seen;
}

test("a filter that few replays pass reads four pages at once, two lists together too", async () => {
  const f = filters({ tag: "no-such-tag" });
  assert.equal((await pagesAsked([LISTS.recorded], f, 24)).most, 4);
  assert.equal((await pagesAsked([LISTS.recorded, LISTS.engine], f, 24)).most, 4);
});

test("pages are read ahead by three at most, none once the screen is full", async () => {
  const best = (await view(filters(), "best")).ids;
  const rare = new Set(best.filter((_, i) => i % 30 === 0));
  const list = listOf(RECORDED.map((e) => ({ ...e, tags: rare.has(e.id) ? ["rare"] : [] })));
  const { counts } = list.head.orders.best;
  const cards = 24;
  let needed = 0;
  for (let entries = 0; entries <= 30 * (cards - 1); needed++) entries += counts[needed];
  const { all } = await pagesAsked([list], filters({ tag: "rare" }), cards);
  assert.ok(all >= needed && all <= needed + 3, `${all} pages where ${needed} hold the cards`);
});

test("a page that failed is read when asked again", async () => {
  const { fetchPage } = fetcher();
  let failed = false;
  const failingOnce = async (list, file) => {
    if (failed) return fetchPage(list, file);
    failed = true;
    throw new Error("no answer");
  };
  const stream = viewStream([LISTS.recorded], filters(), SORTS.best, NOW, {
    fetchPage: failingOnce,
  });
  await assert.rejects(takeUpTo(stream, 5), /no answer/);
  assert.deepEqual(
    (await takeUpTo(stream, 5)).map((e) => e.id),
    (await bestIds()).slice(0, 5),
  );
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
  const stream = viewStream(lists, filters(), SORTS[sortName], NOW, { fetchPage });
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
