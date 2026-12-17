import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bestKey,
  compareIn,
  comparePrimary,
  NO_INTEREST,
  primaryOf,
  searchTextOf,
  uploadedAt,
} from "./orders.mjs";

// A made-up index entry (not a real replay).
function entry(over = {}) {
  return {
    id: "0".repeat(32),
    date: "2026-11-30T12:00:00Z",
    map: "Glade",
    durationS: 1200,
    teams: [["alice"], ["bob"]],
    interest: 0.5,
    ...over,
  };
}

const ids = (entries) => entries.map((e) => e.id);

const VARIED = [
  entry({ id: "a", interest: 0.9, date: "2026-10-01T00:00:00Z" }),
  entry({ id: "b", interest: 0.2, date: "2026-11-30T00:00:00Z" }),
  entry({ id: "c", interest: 0.5, date: "2026-11-20T00:00:00Z" }),
  entry({ id: "d", interest: 0.05, date: "2026-12-01T00:00:00Z" }),
  entry({ id: "e", interest: 0, date: "2026-12-01T00:00:00Z" }),
];

test("replays without interest come last in the best order", () => {
  assert.equal(bestKey(entry({ interest: 0 })), NO_INTEREST);
  assert.equal(ids([...VARIED].sort(compareIn("best"))).at(-1), "e");
});

test("the upload time falls back to the game's time", () => {
  assert.equal(uploadedAt(entry()), Date.parse("2026-11-30T12:00:00Z") / 1000);
  assert.equal(
    uploadedAt(entry({ uploaded: "2026-12-02T00:00:00Z" })),
    Date.parse("2026-12-02T00:00:00Z") / 1000,
  );
});

test("orders are total: ties go by id", () => {
  const a = entry({ id: "a" });
  const b = entry({ id: "b" });
  for (const order of ["duration", "played", "map", "players"]) {
    assert.ok(compareIn(order)(a, b) < 0, order);
    assert.ok(compareIn(order)(b, a) > 0, order);
  }
});

test("players: most first, then newest; maps: A to Z, then newest", () => {
  const small = entry({ id: "s", teams: [["a"], ["b"]] });
  const big = entry({
    id: "b",
    teams: [
      ["a", "b"],
      ["c", "d"],
    ],
  });
  assert.deepEqual(ids([small, big].sort(compareIn("players"))), ["b", "s"]);
  const old = entry({ id: "o", map: "Glade", date: "2026-01-01T00:00:00Z" });
  const other = entry({ id: "x", map: "Comet" });
  assert.deepEqual(ids([old, entry(), other].sort(compareIn("map"))), ["x", "0".repeat(32), "o"]);
});

test("first fields compare in the order's own direction", () => {
  assert.equal(primaryOf("duration", entry()), 1200);
  assert.ok(comparePrimary("duration", 2000, 1000) < 0); // longest first
  assert.ok(comparePrimary("map", "Alpha", "Beta") < 0); // A to Z
});

test("a search looks in the map and the players, in lower case", () => {
  assert.equal(searchTextOf(entry({ teams: [["[AB]Alice"], ["Bob"]] })), "glade\n[ab]alice\nbob");
});
