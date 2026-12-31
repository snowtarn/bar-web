import assert from "node:assert/strict";
import { test } from "node:test";
import { AddressRefused } from "../shared/own-address.mjs";
import { pagesOf } from "../shared/page-addresses.mjs";
import {
  countOf,
  entryFetcher,
  loadList,
  loadLists,
  pageFetcher,
  tagsOf,
  withRepeats,
  withSearchText,
} from "./list-source.mjs";

const URL_HEAD = "https://data.example/replays/list.json";
const SITE = pagesOf(new URLSearchParams(), "https://bar.example/landing/", {
  data: "https://data.example/",
});

// A well-formed entry (the fields the page reads), its files on the data host.
const entry = (id, fields = {}) => ({
  id,
  map: "Glade",
  date: "2026-12-01T00:00:00Z",
  durationS: 600,
  teams: [["alice"], ["bob"]],
  enhanced: true,
  rec: `../recordings/${id}/e/k/`,
  details: `${id}.json`,
  ...fields,
});
const serving = (body) => async () => new Response(JSON.stringify(body));
const ORDER = { files: ["pages/p1.json"], counts: [3], first: [1] };
const ORDERS = Object.fromEntries(
  ["best", "uploaded", "played", "duration", "players", "action", "map"].map((o) => [o, ORDER]),
);
const HEAD = {
  format: "bar-replay-list",
  version: 1,
  count: 3,
  maps: [["Glade", 3]],
  tags: [["knockout", 2]],
  search: "pages/s.json",
  orders: ORDERS,
};

const answer = (status, body) => async () =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("a list's head is read and checked", async () => {
  assert.deepEqual(await loadList(URL_HEAD, { fetchFn: answer(200, HEAD) }), {
    url: URL_HEAD,
    head: HEAD,
  });
  await assert.rejects(loadList(URL_HEAD, { fetchFn: answer(200, { format: "x" }) }), (e) =>
    Boolean(e.wrongFormat),
  );
  await assert.rejects(loadList(URL_HEAD, { fetchFn: answer(200, "not json") }), (e) =>
    Boolean(e.wrongFormat),
  );
  await assert.rejects(loadList(URL_HEAD, { fetchFn: answer(404, "") }), (e) => e.status === 404);
});

test("a head whose orders the page cannot read is not a list; a malformed map is left out", async () => {
  const broken = { ...HEAD, orders: { ...ORDERS, best: { files: ["p"], counts: [], first: [] } } };
  await assert.rejects(loadList(URL_HEAD, { fetchFn: answer(200, broken) }), (e) =>
    Boolean(e.wrongFormat),
  );
  const maps = [
    ["Glade", 3],
    [null, 1],
    ["Comet", "x"],
  ];
  const { head } = await loadList(URL_HEAD, { fetchFn: answer(200, { ...HEAD, maps }) });
  assert.deepEqual(head.maps, [["Glade", 3]]);
});

test("a malformed tag is left out; a head without tags has none", async () => {
  const tags = [["knockout", 2], ["finals"], "x"];
  const read = async (body) => (await loadList(URL_HEAD, { fetchFn: answer(200, body) })).head;
  assert.deepEqual((await read({ ...HEAD, tags })).tags, [["knockout", 2]]);
  assert.deepEqual((await read({ ...HEAD, tags: undefined })).tags, []);
});

test("a replay's entry is read from its details file, beside the head", async () => {
  const asked = [];
  const fetchEntry = entryFetcher(SITE, async (url) => {
    asked.push(url);
    return Response.json({ id: "a", entry: entry("a") });
  });
  const list = { url: URL_HEAD, head: HEAD };
  assert.equal((await fetchEntry(list, "a")).rec, "https://data.example/recordings/a/e/k/");
  assert.deepEqual(asked, ["https://data.example/replays/a.json"]);
});

test("a replay whose details are gone or carry no entry has none; a failure is no such answer", async () => {
  const list = { url: URL_HEAD, head: HEAD };
  const read = (fetchFn) => entryFetcher(SITE, fetchFn)(list, "a");
  assert.equal(await read(answer(404, "")), null);
  assert.equal(await read(answer(200, { id: "a" })), null);
  await assert.rejects(read(answer(503, "")), (e) => e.status === 503);
});

test("a page is fetched once, from beside the head; a failed one is asked again", async () => {
  const asked = [];
  let fail = true;
  const fetchPage = pageFetcher(SITE, async (url) => {
    asked.push(url);
    if (fail) {
      fail = false;
      return new Response("", { status: 503 });
    }
    return new Response(JSON.stringify({ replays: [entry("a")] }));
  });
  const list = { url: URL_HEAD, head: HEAD };
  await assert.rejects(fetchPage(list, "pages/p1.json"));
  assert.deepEqual(
    (await fetchPage(list, "pages/p1.json")).map((e) => e.id),
    ["a"],
  );
  await fetchPage(list, "pages/p1.json");
  assert.deepEqual(asked, Array(2).fill("https://data.example/replays/pages/p1.json"));
});

test("the lists' counts and tags add up", () => {
  const other = {
    head: {
      count: 2,
      maps: [
        ["Comet", 1],
        ["Glade", 1],
      ],
      tags: [
        ["glade", 2],
        ["knockout", 1],
      ],
    },
  };
  const lists = [{ head: HEAD }, other];
  assert.equal(countOf(lists), 5);
  assert.deepEqual(tagsOf(lists), [
    ["knockout", 3],
    ["glade", 2],
  ]);
});

test("the tags of a game's size are not offered", () => {
  const head = {
    count: 3,
    maps: [],
    tags: [
      ["1v1", 2],
      ["small", 1],
      ["glade", 1],
    ],
  };
  assert.deepEqual(tagsOf([{ head }]), [["glade", 1]]);
});

test("a page holding a hostile or malformed entry shows the rest", async () => {
  const replays = [
    entry("a"),
    entry("script", { rec: "javascript:alert(document.domain)//" }),
    entry("elsewhere", { rec: "https://evil.example/recordings/x/" }),
    entry("thumb", { thumb: "//evil.example/t.png" }),
    entry("malformed", { map: null }),
    entry("b"),
  ];
  const fetchPage = pageFetcher(SITE, serving({ replays }));
  const shown = await fetchPage({ url: URL_HEAD, head: HEAD }, "pages/p1.json");
  assert.deepEqual(
    shown.map((e) => e.id),
    ["a", "b"],
  );
});

test("a head naming a page or search file on another origin is refused before any fetch", async () => {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(url);
    return new Response("{}");
  };
  const list = { url: URL_HEAD, head: { ...HEAD, search: "https://evil.example/s.json" } };
  assert.throws(
    () => pageFetcher(SITE, fetchFn)(list, "https://evil.example/p.json"),
    AddressRefused,
  );
  assert.throws(() => pageFetcher(SITE, fetchFn)(list, "javascript:x//p.json"), AddressRefused);
  await assert.rejects(withSearchText(list, SITE, fetchFn), AddressRefused);
  assert.deepEqual(asked, []);
});

const DEV_HEAD = "https://dev.example/replays/list.json";

// Answers HEAD at the addresses in `heads`, 404 at the others, and throws at those in `fail`.
const sourcesServing =
  (heads, fail = []) =>
  async (url) => {
    if (fail.includes(url)) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(HEAD), { status: heads.includes(url) ? 200 : 404 });
  };
const urlsOf = (lists) => lists.map((list) => list.url);

test("each data source's list loads, in the sources' order", async () => {
  const fetchFn = sourcesServing([DEV_HEAD, URL_HEAD]);
  assert.deepEqual(urlsOf(await loadLists([DEV_HEAD, URL_HEAD], { fetchFn })), [
    DEV_HEAD,
    URL_HEAD,
  ]);
});

test("a source whose list is missing or fails is left out; the others are shown", async () => {
  const missing = sourcesServing([URL_HEAD]);
  assert.deepEqual(urlsOf(await loadLists([DEV_HEAD, URL_HEAD], { fetchFn: missing })), [URL_HEAD]);
  const failing = sourcesServing([DEV_HEAD], [URL_HEAD]);
  assert.deepEqual(urlsOf(await loadLists([DEV_HEAD, URL_HEAD], { fetchFn: failing })), [DEV_HEAD]);
});

test("when no source's list loads, the first one's failure is told", async () => {
  const fetchFn = sourcesServing([], [URL_HEAD]);
  await assert.rejects(loadLists([DEV_HEAD, URL_HEAD], { fetchFn }), (error) => {
    assert.equal(error.status, 404);
    return true;
  });
});

test("a later list's repeats are the ids of the lists before it", async () => {
  const ids = { [DEV_HEAD]: ["a", "b"], [URL_HEAD]: ["b", "c"], third: ["d"] };
  const lists = [DEV_HEAD, URL_HEAD, "third"].map((url) => ({ url, head: HEAD }));
  const fetchPage = async (list) => ids[list.url].map((id) => entry(id));
  const [dev, data, third] = await withRepeats(lists, fetchPage);
  assert.equal(dev.repeats, undefined);
  assert.deepEqual([...data.repeats], ["a", "b"]);
  assert.deepEqual([...third.repeats].sort(), ["a", "b", "c"]);
});

test("an entry's files are its own list's", async () => {
  const site = pagesOf(new URLSearchParams(), "https://bar.example/landing/", {
    data: "https://dev.example/",
    fallbackData: ["https://data.example/"],
  });
  const fetchPage = pageFetcher(site, serving({ replays: [entry("a")] }));
  const [got] = await fetchPage({ url: URL_HEAD, head: HEAD }, "pages/p1.json");
  assert.equal(got.rec, "https://data.example/recordings/a/e/k/");
  assert.equal(got.details, "https://data.example/replays/a.json");
});
