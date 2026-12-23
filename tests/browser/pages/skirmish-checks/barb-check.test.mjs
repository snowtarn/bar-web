import assert from "node:assert/strict";
import { test } from "node:test";
import { barbProblems, checkBarb, GIVE_UP_FRAMES } from "./barb-check.mjs";

const BARB = { ai: "BARb" };

// The page's view of a game's units, given the team of each.
const unitsOf = (...teams) => ({ ids: () => teams.map((_, id) => id), team: (id) => teams[id] });

test("BARb that has built something passes", () => {
  assert.deepEqual(barbProblems([BARB], unitsOf(0, 1, 1)), []);
});

test("BARb with its commander alone, or with nothing, built nothing", () => {
  assert.deepEqual(barbProblems([BARB], unitsOf(0, 1)), ["BARb on team 1 built nothing (1 units)"]);
  assert.deepEqual(barbProblems([BARB], unitsOf(0)), ["BARb on team 1 built nothing (0 units)"]);
});

test("every opponent has to build", () => {
  assert.deepEqual(barbProblems([BARB, BARB], unitsOf(0, 1, 1, 2)), [
    "BARb on team 2 built nothing (1 units)",
  ]);
});

test("an opponent that is not BARb fails, as does a game without one", () => {
  assert.deepEqual(barbProblems([{ ai: "SimpleAI" }], unitsOf(0, 1, 1)), [
    "team 1 plays SimpleAI, not BARb",
  ]);
  assert.equal(barbProblems([], unitsOf(0)).length, 1);
});

// A game that moves 100 frames at each look at its frame. Team 1 builds from `buildsAt` on.
function gameBuildingAt(buildsAt) {
  let now = 0;
  return {
    get frame() {
      now += 100;
      return now;
    },
    ids: () => (now >= buildsAt ? [1, 2] : [1]),
    team: () => 1,
  };
}

const check = (buildsAt) =>
  checkBarb({ ais: [BARB], frames: 300, units: gameBuildingAt(buildsAt) });

test("the check plays its frames, then ends once BARb has built", async () => {
  const { ok, frame } = await check(0);
  assert.equal(ok, true);
  assert.ok(frame >= 300 && frame < GIVE_UP_FRAMES);
});

test("a BARb that starts building later is waited for", async () => {
  const { ok, frame } = await check(800);
  assert.equal(ok, true);
  assert.ok(frame >= 800);
});

test("a BARb that never builds is given up on", async () => {
  const { ok, frame } = await check(Number.POSITIVE_INFINITY);
  assert.equal(ok, false);
  assert.ok(frame >= GIVE_UP_FRAMES);
});
