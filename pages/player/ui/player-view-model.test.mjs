import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inkOn,
  playerOverview,
  resourceBar,
  resourceFigures,
  resourcePlayer,
  rowOf,
  sumBars,
} from "./player-view-model.mjs";

const stock = (current, storage, income = 0, expense = 0) => ({
  current,
  storage,
  income,
  expense,
});
const team = (id, allyTeam, extra = {}) => ({
  id,
  allyTeam,
  colour: [1, 0, 0],
  name: `team ${id}`,
  present: true,
  gaia: false,
  ai: false,
  ...extra,
});
const state = (unitCount, metal, energy = stock(0, 0)) => ({
  present: true,
  dead: false,
  unitCount,
  metal,
  energy,
});

const world = {
  teams: [team(0, 1), team(1, 0), team(2, 0), team(3, 2, { gaia: true })],
  players: [
    { team: 0, name: "Alice", spectator: false },
    { team: 1, name: "Bob", spectator: false },
    { team: 2, name: "Carol", spectator: false },
    { team: 0, name: "Watcher", spectator: true },
  ],
  states: {
    teams: [
      state(10, stock(50, 100, 5, 2)),
      state(20, stock(100, 1000, 10, 4)),
      state(30, stock(300, 1000, 20, 1)),
    ],
  },
  statistics: { teams: [{ unitsKilled: 3, unitsDied: 1 }] },
  cameras: { players: [{ player: 7, team: 1 }], samples: { 7: [[0, 1, 2, 3, 0, 100]] } },
};

test("ally teams come in id order, players numbered through, gaia left out", () => {
  const o = playerOverview(world);
  assert.deepEqual(
    o.allyTeams.map((g) => [g.label, g.rows.map((r) => `${r.number} ${r.name}`)]),
    [
      ["Team 1", ["1 Bob", "2 Carol"]],
      ["Team 2", ["3 Alice"]],
    ],
  );
  assert.deepEqual(o.spectators, ["Watcher"]);
});

test("a row has stored resources against storage, flows, units, kills and losses", () => {
  const alice = rowOf(playerOverview(world), 0);
  assert.equal(alice.metal.fill, 0.5);
  assert.deepEqual([alice.metal.income, alice.metal.expense], [5, 2]);
  assert.deepEqual([alice.units, alice.killed, alice.lost], [10, 3, 1]);
  assert.equal(rowOf(playerOverview(world), 1).killed, null);
});

test("an ally team's header sums its teams' resources", () => {
  const first = playerOverview(world).allyTeams[0];
  assert.deepEqual([first.metal.current, first.metal.storage], [400, 2000]);
  assert.equal(first.metal.fill, 0.2);
  assert.equal(first.metal.income, 30);
});

test("a camera can be followed only when the replay has samples of it", () => {
  assert.equal(rowOf(playerOverview(world), 1).cameraPlayer, 7);
  assert.equal(rowOf(playerOverview(world), 0).cameraPlayer, null);
});

test("the team whose view is shown is marked, or all", () => {
  assert.equal(playerOverview(world, 1).allyTeams[1].viewing, true);
  assert.equal(playerOverview(world, 1).viewingAll, false);
  assert.equal(playerOverview(world).viewingAll, true);
});

test("bars never overflow and an empty storage is an empty bar", () => {
  assert.equal(resourceBar(stock(150, 100)).fill, 1);
  assert.equal(resourceBar(stock(5, 0)).fill, 0);
  assert.equal(sumBars([]).fill, 0);
});

test("a team's number is written in black on light colours and white on dark ones", () => {
  assert.equal(inkOn([1, 1, 0]), "#000");
  assert.equal(inkOn([0, 0, 1]), "#fff");
});

test("the top bars follow the camera, then the expanded row, within the chosen fog", () => {
  const all = playerOverview(world);
  assert.equal(resourcePlayer(all, { followed: 7, expanded: 2 }).name, "Bob");
  assert.equal(resourcePlayer(all, { followed: null, expanded: 2 }).name, "Carol");
  const fog = playerOverview(world, 1);
  assert.equal(resourcePlayer(fog, { followed: null, expanded: 2 }).name, "Alice");
});

test("in free camera the bars start with a living player and skip Gaia", () => {
  const states = structuredClone(world.states);
  states.teams[1].dead = true;
  const overview = playerOverview({ ...world, states });
  const free = { followed: null, expanded: null };
  assert.equal(resourcePlayer(overview, free).name, "Carol");
  assert.equal(resourcePlayer(playerOverview({ teams: [world.teams[3]] }), free), null);
});

test("the top bars distinguish income and expense even when their net rounds to zero", () => {
  assert.deepEqual(resourceFigures(stock(517.5, 1151, 8.4375, 8.125)), {
    stored: "518 / 1151",
    income: "+8.4/s",
    expense: "−8.1/s",
  });
});
