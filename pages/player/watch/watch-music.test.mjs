import assert from "node:assert/strict";
import { test } from "node:test";
import { gameClock, meterAt, storeBase } from "./watch-music.mjs";

const player = (frame) => ({
  manifest: { frames: { first: 30, perSecond: 30 } },
  frame,
  lastFrame: 930,
});

test("the game's clock counts seconds from the recording's first frame", () => {
  assert.equal(gameClock(player(30)).second(), 0);
  assert.equal(gameClock(player(95)).second(), 2);
});

test("the game has begun after its first frame and ended at its last", () => {
  assert.equal(gameClock(player(30)).begun(), false);
  assert.equal(gameClock(player(31)).begun(), true);
  assert.equal(gameClock(player(929)).ended(), false);
  assert.equal(gameClock(player(930)).ended(), true);
});

test("the meter is 0 before the statistics arrive, and its last value past their end", () => {
  assert.equal(meterAt(new Float64Array(0), 5), 0);
  assert.equal(meterAt(Float64Array.of(1, 2, 3), 1), 2);
  assert.equal(meterAt(Float64Array.of(1, 2, 3), 9), 3);
});

test("the content store's address loses its trailing slash", () => {
  assert.equal(storeBase("https://data.example/content/"), "https://data.example/content");
  assert.equal(storeBase("/content"), "/content");
});
