import assert from "node:assert/strict";
import { test } from "node:test";
import { sightProblem } from "./sight.ts";

test("a player who sees its own ally team's view has no problem", () => {
  assert.equal(sightProblem("friend", { team: 2, allyTeam: 1, view: 1 }), null);
});

test("a player who sees everything, or another ally team, has a problem", () => {
  assert.match(sightProblem("friend", { team: 2, allyTeam: 1, view: -1 }) ?? "", /friend/);
  assert.match(sightProblem("friend", { team: 2, allyTeam: 1, view: 2 }) ?? "", /ally team 2/);
});

test("a sight that could not be read is a problem", () => {
  assert.match(sightProblem("host", null) ?? "", /could not be read/);
});
