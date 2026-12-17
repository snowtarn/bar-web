import assert from "node:assert/strict";
import { test } from "node:test";
import { outcome, standings } from "./game-result.mjs";

const team = (id, allyTeam, gaia = false) => ({ id, allyTeam, present: true, gaia });
const TEAMS = [team(0, 0), team(1, 1), team(2, 2, true)];
const states = (...deadTeams) => ({
  frame: 1,
  teams: TEAMS.map((t) => ({ team: t.id, present: true, dead: deadTeams.includes(t.id) })),
});

test("the game goes on while both sides have a team alive", () => {
  assert.equal(outcome(TEAMS, states(), 0), null);
});

test("the player loses when their side is dead and wins when the other is", () => {
  assert.equal(outcome(TEAMS, states(0), 0), "lost");
  assert.equal(outcome(TEAMS, states(1), 0), "won");
});

test("Gaia is never a side", () => {
  assert.equal(outcome(TEAMS, states(2), 0), null);
});

test("without the tables there is no outcome yet", () => {
  assert.equal(outcome([], null, 0), null);
  assert.equal(outcome(TEAMS, null, 0), null);
});

const FOUR = [team(0, 0), team(1, 0), team(2, 1), team(3, 1), team(4, 2, true)];
const deadOf = (...ids) => ({ teams: ids.map((id) => ({ team: id, dead: true })) });

test("with allies, the player's side is out only when all of it is", () => {
  const states = (...ids) => deadOf(...ids);
  assert.equal(outcome(FOUR, states(0), 0), null);
  assert.equal(outcome(FOUR, states(0, 1), 0), "lost");
  assert.equal(outcome(FOUR, states(2), 0), null);
  assert.equal(outcome(FOUR, states(2, 3), 0), "won");
});

test("in a free-for-all the player wins when every other team is out", () => {
  const ffa = [team(0, 0), team(1, 1), team(2, 2), team(3, 3)];
  assert.equal(outcome(ffa, deadOf(1, 2), 0), null);
  assert.equal(outcome(ffa, deadOf(1, 2, 3), 0), "won");
  assert.equal(outcome(ffa, deadOf(0), 0), "lost");
});

test("the standings say which ally team is out, leaving Gaia aside", () => {
  assert.deepEqual(standings(FOUR, deadOf(2, 3)), [
    { allyTeam: 0, teams: [0, 1], out: false },
    { allyTeam: 1, teams: [2, 3], out: true },
  ]);
  assert.equal(standings(FOUR, deadOf(2))[1].out, false);
  assert.equal(standings(FOUR, null)[1].out, false);
});
