import assert from "node:assert/strict";
import { test } from "node:test";
import { hurtWatch } from "./commander-hurt.mjs";

const TEAM = 0;
const DEFS = [{ commander: true }, { commander: false }];

// Whether the edge shows after one unit's health goes from full to `health`.
function shownFor({ def = 0, team = TEAM, health = 0.9, inView = false } = {}) {
  let now = 1;
  const hurt = hurtWatch({
    units: {
      ids: () => [7],
      def: () => def,
      team: () => team,
      health: () => now,
      position: () => [0, 0, 0],
    },
    unitDefs: () => DEFS,
    team: TEAM,
    inView: () => inView,
  });
  assert.equal(hurt(), false);
  now = health;
  return hurt();
}

test("a hit on the player's commander out of view shows", () => {
  assert.equal(shownFor(), true);
});

test("a commander in view does not need it", () => {
  assert.equal(shownFor({ inView: true }), false);
});

test("a scratch, another unit and another team's commander do not show", () => {
  assert.equal(shownFor({ health: 0.9999 }), false);
  assert.equal(shownFor({ def: 1 }), false);
  assert.equal(shownFor({ team: 1 }), false);
});
