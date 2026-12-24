import assert from "node:assert/strict";
import { test } from "node:test";
import { sizeLabel } from "../shared/watch-order.mjs";
import {
  activeChoices,
  clearChoices,
  countLine,
  filterChips,
  LENGTH_BOUNDS,
  lengthClass,
  matches,
  offeredSorts,
  passesAll,
  playersOf,
  readFilters,
  SINCE,
  SORTS,
  searchHref,
  sizeOf,
  tagChoices,
  tagHref,
  tagLabel,
  tagList,
  toggleTag,
  writeFilters,
} from "./filter.mjs";
import { ORDER_NAMES } from "./orders.mjs";

const NOW = Date.parse("2026-12-01T12:00:00Z");

// A made-up index entry (not a real replay).
function entry(over = {}) {
  return {
    id: "0".repeat(32),
    date: "2026-11-30T12:00:00Z",
    map: "Glade",
    durationS: 1200,
    teams: [["alice"], ["bob"]],
    enhanced: true,
    interest: 0.5,
    measures: { dpm: 100 },
    ...over,
  };
}

const filters = (over = {}) => ({ ...readFilters(new URLSearchParams()), ...over });

test("filters are read from the address, unknown values dropped", () => {
  const f = readFilters(new URLSearchParams("q=%20Bob%20&len=forever&sort=latest"));
  assert.equal(f.q, "Bob");
  assert.equal(f.len, "");
  assert.equal(f.sort, "latest");
  assert.equal(f.all, false);
});

test("filters are written back, defaults left out, other parameters kept", () => {
  const params = writeFilters(new URLSearchParams("index=/x.json"), filters({ q: "bob" }));
  assert.equal(params.toString(), "index=%2Fx.json&q=bob");
});

test("a size that is not a team size is dropped", () => {
  assert.equal(readFilters(new URLSearchParams("size=duel")).size, "");
  assert.ok(matches(entry(), readFilters(new URLSearchParams("size=huge")), NOW));
});

test("a team size is exact: two sides of that many each, or three sides or more", () => {
  const sides = (...counts) => counts.map((n) => Array.from({ length: n }, (_, i) => `p${i}`));
  assert.equal(sizeOf(sides(1, 1)), "1v1");
  assert.equal(sizeOf(sides(8, 8)), "8v8");
  assert.equal(sizeOf(sides(1, 1, 1)), "ffa");
  assert.equal(sizeOf(sides(2, 3)), "");
  assert.equal(sizeOf(sides(25, 25)), "large");
  assert.equal(sizeOf(sides(8, 9)), "large");
  assert.ok(matches(entry(), filters({ size: "1v1" }), NOW));
  assert.ok(!matches(entry(), filters({ size: "2v2" }), NOW));
});

test("a two-sided team size says its number of players; free for all does not", () => {
  assert.equal(playersOf("1v1"), 2);
  assert.equal(playersOf("8v8"), 16);
  assert.equal(playersOf("ffa"), null);
  assert.equal(playersOf("large"), null);
  assert.equal(playersOf(""), null);
});

test("a player's link searches for them, its filters cleared and its order kept", () => {
  const here = "http://site/replays?list=%2Fl.json&sort=long&replay=x#feedback";
  assert.equal(searchHref("Bob", here), "http://site/replays?list=%2Fl.json&sort=long&q=Bob");
});

test("a tag is read from the address only when it is a slug", () => {
  assert.equal(readFilters(new URLSearchParams("tag=fight-night")).tag, "fight-night");
  assert.equal(readFilters(new URLSearchParams("tag=Fight%20Night")).tag, "");
  assert.equal(readFilters(new URLSearchParams("tag=-x")).tag, "");
  assert.equal(readFilters(new URLSearchParams("tag=system:keep")).tag, ""); // never listed
});

test("several tags are read from the address, each a slug, once each", () => {
  assert.equal(readFilters(new URLSearchParams("tag=1v1,t3,1v1,Bad")).tag, "1v1,t3");
  assert.deepEqual(tagList("1v1,t3"), ["1v1", "t3"]);
  assert.deepEqual(tagList(""), []);
  assert.equal(toggleTag("1v1", "t3"), "1v1,t3");
  assert.equal(toggleTag("1v1,t3", "1v1"), "t3");
});

test("with several tags a replay needs all of them", () => {
  const both = filters({ tag: "knockout,1v1" });
  assert.ok(matches(entry({ tags: ["1v1", "knockout"] }), both, NOW));
  assert.ok(!matches(entry({ tags: ["knockout"] }), both, NOW));
});

test("the list is most watched first until another order is chosen", () => {
  assert.equal(readFilters(new URLSearchParams()).sort, "watched");
  assert.equal(readFilters(new URLSearchParams("sort=best")).sort, "best");
  assert.equal(
    writeFilters(new URLSearchParams(), filters({ sort: "best" })).toString(),
    "sort=best",
  );
});

test("the tag filter lets through replays with that tag", () => {
  assert.ok(matches(entry({ tags: ["knockout", "1v1"] }), filters({ tag: "knockout" }), NOW));
  assert.ok(!matches(entry({ tags: ["1v1"] }), filters({ tag: "knockout" }), NOW));
  assert.ok(!matches(entry(), filters({ tag: "knockout" }), NOW));
  assert.ok(!passesAll(filters({ tag: "knockout" })));
});

test("a tag's link filters by it, the other filters kept; without a tag it clears it", () => {
  const here = "http://site/replays?size=1v1&sort=long&replay=x#feedback";
  const tagged = tagHref("finals", here);
  assert.equal(tagged, "http://site/replays?size=1v1&sort=long&tag=finals");
  assert.equal(tagHref("", tagged), "http://site/replays?size=1v1&sort=long");
  assert.equal(tagHref("", "http://site/replays?tag=finals"), "http://site/replays");
});

test("a tag chosen in the panel and one from a chip are the same address", () => {
  const here = new URLSearchParams("sort=long");
  const params = writeFilters(here, { ...readFilters(here), tag: "knockout" });
  assert.equal(params.toString(), "sort=long&tag=knockout");
  assert.equal(
    `http://site/replays?${params}`,
    tagHref("knockout", "http://site/replays?sort=long"),
  );
  assert.equal(readFilters(params).tag, "knockout");
});

test("the tag panel offers the lists' tags, and the one filtered by", () => {
  const tags = [
    ["1v1", 3],
    ["knockout", 1],
  ];
  assert.deepEqual(tagChoices(tags, ""), ["1v1", "knockout", "t3"]);
  assert.deepEqual(tagChoices(tags, "knockout,t3"), ["1v1", "knockout", "t3"]);
  assert.deepEqual(tagChoices(tags, "finals"), ["1v1", "knockout", "t3", "finals"]);
});

test("the size label counts each team's players", () => {
  assert.equal(sizeLabel([["a"], ["b"]]), "1v1");
  assert.equal(sizeLabel([]), "");
});

test("the filter icon counts the panel's choices that differ from their defaults", () => {
  assert.equal(activeChoices(filters()), 0);
  assert.equal(activeChoices(filters({ q: "bob", sort: "best" })), 0);
  assert.equal(activeChoices(filters({ size: "2v2", since: "7", all: true })), 3);
  assert.equal(activeChoices(filters({ tag: "knockout,t3" })), 2);
});

test("clearing puts the panel's choices back and keeps the search and the order", () => {
  const chosen = {
    ...{ q: "bob", sort: "short", size: "1v1", len: "long" },
    tag: "knockout,t3",
  };
  assert.deepEqual(clearChoices(filters(chosen)), filters({ q: "bob", sort: "short" }));
});

test("lengths", () => {
  assert.equal(lengthClass(600), "short");
  assert.equal(lengthClass(1800), "medium");
  assert.equal(lengthClass(4000), "long");
});

test("search finds a map or a player, in any case", () => {
  assert.ok(matches(entry(), filters({ q: "BO" }), NOW));
  assert.ok(matches(entry(), filters({ q: "gla" }), NOW));
  assert.ok(!matches(entry(), filters({ q: "carol" }), NOW));
});

test("each filter lets through only its replays", () => {
  assert.ok(!matches(entry(), filters({ len: "long" }), NOW));
  assert.ok(matches(entry(), filters({ since: "7" }), NOW));
  assert.ok(!matches(entry({ date: "2026-11-01T00:00:00Z" }), filters({ since: "7" }), NOW));
});

test("enhanced replays only, unless all are asked for", () => {
  const engineOnly = entry({ enhanced: false });
  assert.ok(!matches(engineOnly, filters(), NOW));
  assert.ok(matches(engineOnly, filters({ all: true }), NOW));
});

test("every length's bounds hold exactly its replays", () => {
  for (const durationS of [0, 899, 900, 2400, 2401, 9000]) {
    const len = lengthClass(durationS);
    const { from, to } = LENGTH_BOUNDS[len];
    assert.ok(
      (from === null || durationS <= from) && (to === null || durationS >= to),
      `${durationS}`,
    );
  }
});

test("each order menu choice names a list order", () => {
  for (const sort of Object.values(SORTS)) assert.ok(ORDER_NAMES.includes(sort.order), sort.label);
  assert.deepEqual(SORTS.oldest, { label: "Oldest", order: "played", reverse: true });
});

test("the order menu offers these orders and no other", () => {
  assert.deepEqual(
    Object.values(offeredSorts(false)).map((sort) => sort.label),
    [
      "Newest",
      "Best",
      "Oldest",
      "Longest",
      "Shortest",
      "Most players",
      "Most action",
      "Map A to Z",
    ],
  );
  assert.equal(offeredSorts(true).watched.label, "Most watched");
  assert.equal(readFilters(new URLSearchParams("sort=uploaded")).sort, "watched");
});

test("the age filter offers the last 24 hours, 7 days and 30 days, and no other", () => {
  assert.deepEqual(Object.values(SINCE), ["last 24 hours", "last 7 days", "last 30 days"]);
  assert.equal(readFilters(new URLSearchParams("since=365")).since, "");
  assert.equal(readFilters(new URLSearchParams("since=7")).since, "7");
});

test("only a search or a filter narrows the list", () => {
  assert.ok(passesAll(filters({ sort: "long", all: true })));
  assert.ok(!passesAll(filters({ q: "x" })));
  assert.ok(!passesAll(filters({ since: "7" })));
  assert.ok(!passesAll(filters({ size: "ffa" })));
  assert.ok(!passesAll(filters({ tag: "t3" })));
});

test("the count: all of them, or how many a filter let through, or at least how many so far", () => {
  assert.equal(
    countLine({ shown: 24, done: false, total: 1234, filtered: false }),
    "1,234 replays",
  );
  assert.equal(countLine({ shown: 13, done: true, total: 62, filtered: true }), "13 of 62 replays");
  assert.equal(
    countLine({ shown: 24, done: false, total: 62, filtered: true }),
    "At least 24 of 62 replays",
  );
});

test("each chosen filter is a chip leading to the list without it", () => {
  const here = "http://site/replays?size=8v8&len=short&since=7&tag=finals&sort=long";
  const chips = filterChips(readFilters(new URL(here).searchParams), here);
  assert.deepEqual(chips, [
    { text: "finals", href: "http://site/replays?size=8v8&len=short&since=7&sort=long" },
    { text: "8v8", href: "http://site/replays?len=short&since=7&tag=finals&sort=long" },
    { text: "under 15 min", href: "http://site/replays?size=8v8&since=7&tag=finals&sort=long" },
    { text: "last 7 days", href: "http://site/replays?size=8v8&len=short&tag=finals&sort=long" },
  ]);
});

test("the tier 3 tag says what it means, other tags show as they are", () => {
  const here = "http://site/replays?tag=t3";
  const [chip] = filterChips(readFilters(new URL(here).searchParams), here);
  assert.equal(chip.text, "tier 3 units");
  assert.equal(tagLabel("finals"), "finals");
});

test("no filter chosen has no chip", () => {
  const here = "http://site/replays?q=glade&sort=long";
  assert.deepEqual(filterChips(readFilters(new URL(here).searchParams), here), []);
});
