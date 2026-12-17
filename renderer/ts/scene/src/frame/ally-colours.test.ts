import assert from "node:assert/strict";
import { test } from "node:test";
import type { TeamInfo } from "../reader/records.ts";
import { oneColourPerAllyTeam } from "./ally-colours.ts";

const team = (id: number, allyTeam: number, colour: number, gaia = false): TeamInfo => ({
  id,
  present: true,
  gaia,
  ai: false,
  allyTeam,
  colour: [colour, 0, 0],
  name: `t${id}`,
});

const colours = (teams: TeamInfo[]) => teams.map((t) => t.colour[0]);

test("each team takes the colour of its ally team's first team", () => {
  const teams = [team(0, 0, 0.1), team(1, 1, 0.2), team(2, 0, 0.3), team(3, 1, 0.4)];
  assert.deepEqual(colours(oneColourPerAllyTeam(teams)), [0.1, 0.2, 0.1, 0.2]);
});

test("the first team is the one with the lowest id, in whatever order the teams come", () => {
  const teams = [team(2, 0, 0.3), team(0, 0, 0.1)];
  assert.deepEqual(colours(oneColourPerAllyTeam(teams)), [0.1, 0.1]);
});

test("Gaia keeps its own colour and gives none", () => {
  const teams = [team(0, 2, 0.9, true), team(1, 2, 0.2)];
  assert.deepEqual(colours(oneColourPerAllyTeam(teams)), [0.9, 0.2]);
});
