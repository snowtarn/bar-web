import assert from "node:assert/strict";
import { test } from "node:test";
import { LevelChoice, levelBit, OWN_MODEL, standIn } from "./level-choice.ts";

const DEF = 3;
const UNIT = 7;

// A definition whose three levels are off by 0, 1 and 4 elmos, these of them loaded.
function choice(loaded = [1, 2, 3]): LevelChoice {
  const levels = new LevelChoice(8);
  levels.reserveIds(16);
  levels.set(DEF, [0, 1, 4]);
  for (const level of loaded) levels.setLoaded(DEF, level, true);
  return levels;
}

const bits = (...levels: number[]) => levels.reduce((all, level) => all | levelBit(level), 0);

test("a unit gets the coarsest level whose error is at most a pixel", () => {
  assert.equal(choice().choose(UNIT, DEF, 0.2), 3);
  assert.equal(choice().choose(UNIT, DEF, 0.5), 2);
  assert.equal(choice().choose(UNIT, DEF, 2), 1);
});

test("more tolerance gives coarser levels", () => {
  const levels = choice();
  levels.tolerance = 8;
  assert.equal(levels.choose(UNIT, DEF, 2), 3);
});

test("a definition without levels is drawn as its own model and wants none", () => {
  const levels = choice();
  assert.equal(levels.choose(UNIT, DEF + 1, 0.001), OWN_MODEL);
  assert.equal(levels.wanted[DEF + 1], 0);
});

test("a unit goes to a coarser level only once its error is well below the tolerance", () => {
  const levels = choice();
  assert.equal(levels.choose(UNIT, DEF, 0.26), 2);
  assert.equal(levels.choose(UNIT, DEF, 0.24), 2);
  assert.equal(levels.choose(UNIT, DEF, 0.19), 3);
});

test("it goes to a finer level as soon as it needs it", () => {
  const levels = choice();
  assert.equal(levels.choose(UNIT, DEF, 0.24), 3);
  assert.equal(levels.choose(UNIT, DEF, 0.26), 2);
});

test("a shadow is two levels coarser than its unit, down to the last", () => {
  const levels = choice();
  assert.equal(levels.shadowOf(DEF, 1), 3);
  assert.equal(levels.shadowOf(DEF, 2), 3);
  assert.equal(levels.shadowOf(DEF, OWN_MODEL), OWN_MODEL);
});

test("what units and shadows need is wanted, loaded or not, and the nearest unit's scale known", () => {
  const levels = choice([]);
  levels.choose(1, DEF, 0.1);
  levels.choose(2, DEF, 0.5);
  assert.equal(levels.wanted[DEF], bits(2, 3));
  assert.equal(levels.nearness[DEF], 0.5);
  levels.begin();
  assert.equal(levels.wanted[DEF], 0);
});

test("until a level is loaded a finer one stands in, then a slightly coarser one, then the own model", () => {
  assert.equal(standIn(bits(1, 2, 3), 3), 3);
  assert.equal(standIn(bits(1, 2, 4), 3), 2);
  assert.equal(standIn(bits(4), 3), 4);
  assert.equal(standIn(bits(6), 3), OWN_MODEL);
  assert.equal(standIn(0, 3), OWN_MODEL);
});

test("a level dropped again is no longer drawn", () => {
  const levels = choice();
  levels.setLoaded(DEF, 1, false);
  assert.equal(levels.choose(UNIT, DEF, 2), 2);
});
