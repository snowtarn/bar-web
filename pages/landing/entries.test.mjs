import assert from "node:assert/strict";
import { test } from "node:test";
import { pagesOf } from "../shared/page-addresses.mjs";
import { usableEntries, wellFormed, withPageTags } from "./entries.mjs";

const HERE = "https://bar.example/landing/";
const PAGES = pagesOf(new URLSearchParams(), HERE, { data: "https://data.example/" });

const entry = (fields = {}) => ({
  id: "a",
  map: "Map",
  date: "2026-12-01T00:00:00Z",
  durationS: 600,
  teams: [["alice"], ["bob"]],
  game: "BAR",
  enhanced: true,
  rec: "../recordings/a/e/k/",
  details: "details/a.json",
  thumb: "thumbs/m.png",
  ...fields,
});
const ids = (entries) => usableEntries(entries, PAGES).map((e) => e.id);

test("a well-formed entry with addresses on the data host is kept", () => {
  assert.deepEqual(ids([entry()]), ["a"]);
  assert.equal(wellFormed(entry({ date: null })), true);
});

test("one malformed entry is left out, not the list", () => {
  const bad = [
    entry({ id: "b", map: null }),
    entry({ id: "c", teams: "x" }),
    entry({ id: "d", teams: [[null]] }),
    entry({ id: "e", durationS: "long" }),
    entry({ id: "f", activity: null }),
    entry({ id: "g", rec: undefined }),
    entry({ id: "" }),
    null,
  ];
  assert.deepEqual(ids([entry(), ...bad]), ["a"]);
});

test("an entry naming an address the site's rule refuses is left out", () => {
  const hostile = [
    entry({ id: "b", rec: "javascript:alert(1)//" }),
    entry({ id: "c", rec: "https://evil.example/r/" }),
    entry({ id: "d", thumb: "//evil.example/t.png" }),
    entry({ id: "e", details: "https://u:p@data.example/d.json" }),
    entry({ id: "f", minimap: "data:image/png,x" }),
    entry({ id: "g", rec: "../recordings/a/e/k" }), // not a directory
  ];
  assert.deepEqual(ids([...hostile, entry()]), ["a"]);
});

test("tags are optional, and when there a list of words", () => {
  assert.equal(wellFormed(entry({ tags: ["finals", "1v1"] })), true);
  assert.equal(wellFormed(entry({ tags: "finals" })), false);
  assert.equal(wellFormed(entry({ tags: [""] })), false);
});

test("an engine entry needs no recording", () => {
  assert.deepEqual(ids([entry({ enhanced: false, rec: undefined, playable: true })]), ["a"]);
});

test("an index without a list of replays has none", () => {
  assert.deepEqual(usableEntries(undefined, PAGES), []);
});

const tags = (fields) => withPageTags(entry(fields)).tags;

test("a game where a tier 3 unit was built gets the tag t3, others keep their tags", () => {
  assert.deepEqual(tags({ tags: ["glitters"], measures: { tier3: 2 } }), ["glitters", "t3"]);
  assert.deepEqual(tags({ measures: { tier3: 1 } }), ["t3"]);
  assert.deepEqual(tags({ tags: ["glitters"], measures: { tier3: 0 } }), ["glitters"]);
  assert.equal(tags({}), undefined);
});

test("the tags of a game's size are not shown: the player count says it", () => {
  assert.deepEqual(tags({ tags: ["1v1", "glitters"] }), ["glitters"]);
  assert.deepEqual(tags({ tags: ["small", "large", "glitters"], measures: { tier3: 1 } }), [
    "glitters",
    "t3",
  ]);
});
