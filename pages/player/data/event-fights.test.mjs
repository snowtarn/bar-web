import assert from "node:assert/strict";
import { test } from "node:test";
import { fightsOf } from "./event-fights.mjs";

// `count` losses of 300 metal, one a second.
const losses = (count, { frame = 0, x = 1000, z = 1000, team = 0 } = {}) =>
  Array.from({ length: count }, (_, i) => ({ frame: frame + i * 30, team, metal: 300, x, z }));

const merged = (...lists) => lists.flat().sort((a, b) => a.frame - b.frame);

test("losses near each other are one fight, with each team's share", () => {
  const [fight, ...more] = fightsOf(merged(losses(6), losses(4, { x: 1500, team: 1 })));
  assert.equal(more.length, 0);
  assert.deepEqual([fight.units, fight.metal], [10, 3000]);
  assert.deepEqual(fight.teams.get(1), { units: 4, metal: 1200 });
});

test("losses far apart at the same time are two fights", () => {
  assert.equal(fightsOf(merged(losses(6), losses(6, { x: 6000 }))).length, 2);
});

test("a quiet time ends a fight", () => {
  assert.equal(fightsOf(merged(losses(6), losses(6, { frame: 2000 }))).length, 2);
});

test("a fight that never rests is told in parts", () => {
  assert.equal(fightsOf(losses(100)).length, 2);
});

test("a few losses are no fight", () => {
  assert.deepEqual(fightsOf(losses(3)), []);
});
