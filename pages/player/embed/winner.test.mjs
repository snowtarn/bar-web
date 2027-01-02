import assert from "node:assert/strict";
import { test } from "node:test";
import { winnerOf } from "./winner.mjs";

/** A game of a player on each of `sides`, of which those of `out` were eliminated. */
const game = (sides, out) => ({
  teams: sides.map((allyTeam, team) => ({ team, allyTeam })),
  events: out.map((allyTeam) => ({ kind: "ally-eliminated", allyTeam })),
});

test("the winner is the only side left", () => {
  assert.equal(winnerOf(game([0, 1], [0])), 1);
  assert.equal(winnerOf(game([0, 1, 1, 2], [0, 2])), 1);
});

test("nobody is named when several sides are left, or none, or nothing is known", () => {
  assert.equal(winnerOf(game([0, 1], [])), null);
  assert.equal(winnerOf(game([0, 1, 2], [0])), null);
  assert.equal(winnerOf(game([0, 1], [0, 1])), null);
  assert.equal(winnerOf(null), null);
});
