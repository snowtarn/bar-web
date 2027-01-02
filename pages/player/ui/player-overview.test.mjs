import assert from "node:assert/strict";
import { test } from "node:test";
import { playerOverview } from "./player-overview.mjs";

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

const rowOf = (team) => playerOverview(world).rows.find((row) => row.team === team);

test("players come by side, gaia left out, and who watches apart", () => {
  const { rows, spectators } = playerOverview(world);
  assert.deepEqual(
    rows.map((row) => [row.allyTeam, row.name]),
    [
      [0, "Bob"],
      [0, "Carol"],
      [1, "Alice"],
    ],
  );
  assert.deepEqual(spectators, ["Watcher"]);
});

test("a row has resources, units, kills and losses, null where they are not known", () => {
  const alice = rowOf(0);
  assert.deepEqual(alice.metal, stock(50, 100, 5, 2));
  assert.deepEqual([alice.units, alice.killed, alice.lost], [10, 3, 1]);
  assert.equal(rowOf(1).killed, null);
});

test("a camera can be followed only when the replay has samples of it", () => {
  assert.equal(rowOf(1).cameraPlayer, 7);
  assert.equal(rowOf(0).cameraPlayer, null);
});
