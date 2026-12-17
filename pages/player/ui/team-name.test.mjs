import assert from "node:assert/strict";
import { test } from "node:test";
import { allyTeamName, unnamedTeamName } from "./team-name.mjs";

test("ally teams are named from 1", () => {
  assert.equal(allyTeamName(0), "Team 1");
  assert.equal(allyTeamName(1), "Team 2");
});

test("a side without a name is a player, named from 1", () => {
  assert.equal(unnamedTeamName(0), "Player 1");
  assert.equal(unnamedTeamName(2), "Player 3");
});
