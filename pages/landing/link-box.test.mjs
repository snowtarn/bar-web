import assert from "node:assert/strict";
import { test } from "node:test";
import { pagesOf } from "../shared/page-addresses.mjs";
import { ENGINE_NEEDS } from "../ui/engine-support.mjs";
import { linkAction, listedEntry, searchAtStart, splitSearch } from "./link-box.mjs";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const LAPTOP = { coarse: false, memory64: true };
const PHONE = { coarse: true, memory64: true };

test("a replay the index has is watched enhanced, on any device", () => {
  const entries = [{ id: ID, enhanced: true }];
  const action = linkAction(`https://bar-rts.com/replays/${ID}`, entries, PHONE);
  assert.deepEqual(action.offer, ["watch"]);
  assert.equal(action.entry.id, ID);
});

const MIRRORED = { id: ID, playable: true };

test("a mirrored replay runs with the engine where the browser can, and can be requested", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP, { mirrored: MIRRORED }).offer, ["engine", "request"]);
  assert.deepEqual(linkAction(ID, [], PHONE, { mirrored: MIRRORED }).offer, ["engine", "request"]);
  const old = linkAction(ID, [], { ...PHONE, memory64: false }, { mirrored: MIRRORED });
  assert.deepEqual(old.offer, ["engine", "request"]);
  assert.equal(old.missing, ENGINE_NEEDS.memory64);
});

test("a replay the site does not mirror, or whose game files are not there yet, is absent", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP).offer, ["absent", "request"]);
  const unplayable = { ...MIRRORED, playable: false };
  assert.deepEqual(linkAction(ID, [], LAPTOP, { mirrored: unplayable }).offer, [
    "absent",
    "request",
  ]);
});

test("a site without engine replays offers only the request", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP, { engine: false }).offer, ["request"]);
});

test("a site that converts replays offers that in place of the request", () => {
  assert.deepEqual(linkAction(ID, [], LAPTOP, { ask: "convert" }).offer, ["absent", "convert"]);
  const converting = { mirrored: MIRRORED, ask: "converting" };
  assert.deepEqual(linkAction(ID, [], LAPTOP, converting).offer, ["engine", "converting"]);
});

test("text without a replay id says so", () => {
  assert.match(linkAction("hello", [], LAPTOP).error, /names no replay/);
});

test("the search bar's text is a link when it holds a replay id, else a search", () => {
  const link = `https://bar-rts.com/replays/${ID}`;
  assert.deepEqual(splitSearch(` ${link} `), { q: "", link });
  assert.deepEqual(splitSearch(ID), { q: "", link: ID });
  assert.deepEqual(splitSearch(" Glade "), { q: "Glade", link: "" });
});

test("an address without a replay id is a link to answer, not a search that finds nothing", () => {
  for (const link of [
    "https://www.beyondallreason.info/replays",
    "bar-rts.com/replays/cbb8086b",
    "www.example.com",
  ])
    assert.deepEqual(splitSearch(link), { q: "", link });
  for (const q of ["Glacial Gap v1.1", "[teh]N08y", "a.b", "1v1"])
    assert.deepEqual(splitSearch(q), { q, link: "" });
});

const PAGES = pagesOf(new URLSearchParams(), "https://bar.example/", {
  data: "https://data.example/",
});
const FROM = `https://data.example/replays/${ID}.json`;
const LISTED = {
  id: ID,
  enhanced: true,
  map: "Glade",
  date: null,
  durationS: 60,
  teams: [["Amy"], ["Bo"]],
  rec: `../recordings/${ID}/e/k/`,
  thumb: "thumbs/glade.jpg",
};

test("a found replay's list entry is read from beside its details file", () => {
  const entry = listedEntry({ listed: LISTED, from: FROM }, PAGES);
  assert.equal(entry.map, "Glade");
  assert.equal(entry.thumb, "https://data.example/replays/thumbs/glade.jpg");
});

test("a found replay without a list entry, or with a bad one, has none", () => {
  assert.equal(listedEntry({ from: FROM }, PAGES), null);
  assert.equal(listedEntry({ listed: { id: ID }, from: FROM }, PAGES), null);
  const elsewhere = { ...LISTED, thumb: "https://evil.example/x.jpg" };
  assert.equal(listedEntry({ listed: elsewhere, from: FROM }, PAGES), null);
});

const LINK = "https://bar-rts.com/replays/0123456789abcdef0123456789abcdef";

test("the search bar starts with the address's link or search", () => {
  assert.deepEqual(searchAtStart(LINK, "", ""), { text: LINK, q: "" });
  assert.deepEqual(searchAtStart(null, "comet", ""), { text: "comet", q: "comet" });
});

test("what was typed while the page loaded stays", () => {
  assert.deepEqual(searchAtStart(null, "", LINK), { text: LINK, q: "" });
  assert.deepEqual(searchAtStart(null, "comet", "isthmus"), { text: "isthmus", q: "isthmus" });
});
