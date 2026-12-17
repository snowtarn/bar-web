import assert from "node:assert/strict";
import { test } from "node:test";
import { placeProblems, spotInBox } from "./place-check.mjs";

const MAP = { width: 8192, height: 4096 };
const BOX = { xmin: 0, zmin: 0, xmax: 1000, zmax: 2000 };
// An L whose middle (500, 1000) is outside it: the left strip and the bottom strip.
const L_BOX = {
  ...BOX,
  outline: [
    [0, 0],
    [200, 0],
    [200, 1800],
    [1000, 1800],
    [1000, 2000],
    [0, 2000],
  ],
};

const seen = (changes) => ({
  spot: [500, 1000],
  placing: true,
  start: [500, 1000],
  started: true,
  commander: [510, 990],
  alive: true,
  ...changes,
});

test("the spot is the box's middle", () => {
  assert.deepEqual(spotInBox(BOX, MAP), [500, 1000]);
});

test("a box whose middle is outside it gets a spot inside it", () => {
  const [x, z] = spotInBox(L_BOX, MAP);
  assert.ok(x < 200 || z > 1800, `${x} ${z}`);
});

test("without a box the spot is the map's middle", () => {
  assert.deepEqual(spotInBox(undefined, MAP), [4096, 2048]);
});

test("a placed start, a game started and a commander alive at the spot pass", () => {
  assert.deepEqual(placeProblems(seen({})), []);
});

test("each step that went wrong is named", () => {
  assert.match(placeProblems(seen({ placing: false }))[0], /never got to place/);
  assert.match(placeProblems(seen({ start: null }))[0], /placed no start/);
  assert.match(placeProblems(seen({ start: [900, 1000] }))[0], /not at the spot clicked/);
  assert.match(placeProblems(seen({ started: false }))[0], /did not start/);
  assert.match(placeProblems(seen({ commander: null }))[0], /no commander/);
  assert.match(placeProblems(seen({ commander: [800, 1000] }))[0], /not at the start/);
  assert.match(placeProblems(seen({ alive: false }))[0], /commander is gone/);
});
