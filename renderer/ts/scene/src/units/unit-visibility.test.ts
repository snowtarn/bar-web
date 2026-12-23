import assert from "node:assert/strict";
import { test } from "node:test";
import { ViewFlags } from "../reader/layout.ts";
import { ViewCopy } from "../reader/view-copy.ts";
import { Seen, seenAs, TeamView } from "./unit-visibility.ts";

test("allies and units in line of sight are drawn as they are", () => {
  assert.equal(seenAs(0, true), Seen.Visible);
  assert.equal(seenAs(ViewFlags.Los | ViewFlags.Radar, false), Seen.Visible);
});

test("a unit only in radar is a radar blip", () => {
  assert.equal(seenAs(ViewFlags.Radar | ViewFlags.PrevLos, false), Seen.Radar);
});

test("a building seen before is a ghost; a unit seen before is gone", () => {
  assert.equal(seenAs(ViewFlags.PrevLos | ViewFlags.LeavesGhost, false), Seen.Ghost);
  assert.equal(seenAs(ViewFlags.PrevLos, false), Seen.Hidden);
  assert.equal(seenAs(0, false), Seen.Hidden);
});

function view(allyTeam: number) {
  const copy = new ViewCopy(8, 1, 1, 64);
  copy.allyTeam = allyTeam;
  copy.flagsAllyTeam = allyTeam;
  const teamView = new TeamView(copy);
  teamView.setAllyTeams([0, 1]);
  return { copy, teamView };
}

test("in a team's view, units are judged by their flags and their team's ally team", () => {
  const { copy, teamView } = view(1);
  copy.flags[2] = 0;
  copy.flags[3] = ViewFlags.Radar;
  assert.equal(teamView.modeOf(2, 1), Seen.Visible); // own ally team
  assert.equal(teamView.modeOf(2, 0), Seen.Hidden);
  assert.equal(teamView.modeOf(3, 0), Seen.Radar);
  assert.equal(teamView.knowsType(3), false);
  copy.flags[3] |= ViewFlags.PrevLos | ViewFlags.ContRadar;
  assert.equal(teamView.knowsType(3), true);
});

test("without a view (or before its flags arrive) every unit is visible", () => {
  const { copy, teamView } = view(-1);
  assert.equal(teamView.modeOf(2, 0), Seen.Visible);
  copy.allyTeam = 1; // asked for, flags not yet for it
  assert.equal(teamView.active, false);
  assert.equal(teamView.modeOf(2, 0), Seen.Visible);
});

test("all that a team does is shown in its ally team's view, and in none's", () => {
  const { teamView } = view(1);
  assert.deepEqual(
    [0, 1].map((team) => teamView.owns(team)),
    [false, true],
  );
  assert.equal(view(-1).teamView.owns(0), true);
});
