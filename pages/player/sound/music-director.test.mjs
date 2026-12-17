import assert from "node:assert/strict";
import { test } from "node:test";
import { MusicDirector } from "./music-director.mjs";
import { LEVELS } from "./war-meter.mjs";

const TRACKS = {
  peace: ["p1", "p2"],
  warlow: ["l1"],
  warhigh: ["h1"],
  interludes: ["i1"],
  gameover: ["g1"],
  victory: [],
  defeat: [],
};
// A director whose random numbers are all `value` (0.999: no shuffle, and never an interlude).
const director = (value = 0.999) => new MusicDirector(TRACKS, { random: () => value });

test("the meter picks peace, war-low or war-high music", () => {
  assert.equal(director().next(0, false).kind, "peace");
  assert.equal(director().next(LEVELS.low, false).kind, "warlow");
  assert.equal(director().next(LEVELS.high, false).kind, "warhigh");
});

test("an interlude follows war-high music", () => {
  const d = director();
  d.next(LEVELS.high, false);
  assert.equal(d.next(0, false).kind, "interludes");
  assert.equal(d.next(0, false).kind, "peace");
});

test("a kind's tracks are played in turn", () => {
  const d = director();
  assert.deepEqual(
    [d.next(0, false).file, d.next(0, false).file, d.next(0, false).file],
    ["p1", "p2", "p1"],
  );
});

test("the end of the game plays the game-over track", () => {
  assert.deepEqual(director().next(LEVELS.high, true), { kind: "gameover", file: "g1" });
});

test("a kind without tracks gives none", () => {
  const d = new MusicDirector({ ...TRACKS, warhigh: [] }, { random: () => 0.999 });
  assert.equal(d.next(LEVELS.high, false), null);
});

test("peace gives way to a battle; war-high music to a quiet spell", () => {
  const d = director();
  assert.equal(d.givesWay("peace", LEVELS.low), false);
  assert.equal(d.givesWay("peace", LEVELS.high), true);
  assert.equal(d.givesWay("warhigh", LEVELS.high), false);
  assert.equal(d.givesWay("warhigh", 0), true);
});

test("a track may give way after 20 to 60 seconds", () => {
  assert.equal(director(0).interruptAfter(), 20);
  assert.equal(director(0.999).interruptAfter(), 60);
});
