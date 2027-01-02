import assert from "node:assert/strict";
import { test } from "node:test";
import {
  commanderCounts,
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

test("both commander counts stay visible in fog, follow transfers and exclude Gaia", () => {
  const teams = [0, 1, 1, 2, 3];
  const viewer = {
    units: {
      count: teams.length,
      id: (i) => i,
      def: (id) => Number(id === 1),
      team: (id) => teams[id],
    },
    unitDefs: [{ commander: true }, { commander: false }],
  };
  const all = playerOverview(world);
  assert.deepEqual(commanderCounts(all, 0, viewer), { allies: 2, enemies: 1 });
  assert.deepEqual(commanderCounts(all, 1, viewer), { allies: 1, enemies: 2 });
  const fog = playerOverview(world, 0);
  assert.deepEqual(commanderCounts(fog, 0, viewer), { allies: 2, enemies: 1 });
  teams[0] = 2;
  assert.deepEqual(commanderCounts(fog, 0, viewer), { allies: 3, enemies: 0 });
  viewer.units.count = 0;
  assert.deepEqual(commanderCounts(all, 1, viewer), { allies: 0, enemies: 0 });
});

const nameOnBars = (overview, choice) =>
  resourcePlayer(overview, { shown: true, followed: null, expanded: null, ...choice })?.name ??
  null;

test("the top bars follow the camera, then the expanded row, within the chosen fog", () => {
  const all = playerOverview(world);
  assert.equal(nameOnBars(all, { followed: 7, expanded: 2 }), "Bob");
  assert.equal(nameOnBars(all, { expanded: 2 }), "Carol");
  assert.equal(nameOnBars(playerOverview(world, 1), { expanded: 2 }), null);
});

test("no top bars for a player the viewer did not choose", () => {
  assert.equal(nameOnBars(playerOverview(world), {}), null);
});

test("no top bars where they are off, for a followed player neither", () => {
  assert.equal(nameOnBars(playerOverview(world), { shown: false, followed: 7 }), null);
});

test("a link that asks for the top bars has them before a player is chosen, a living one's", () => {
  const states = structuredClone(world.states);
  states.teams[1].dead = true;
  const overview = playerOverview({ ...world, states });
  const asked = { asked: true };
  assert.equal(nameOnBars(overview, asked), "Carol");
  assert.equal(nameOnBars(overview, { ...asked, expanded: 0 }), "Alice");
  assert.equal(nameOnBars(playerOverview({ teams: [world.teams[3]] }), asked), null);
});

test("no top bars for a player who is out or whose numbers are not known", () => {
  const states = structuredClone(world.states);
  states.teams[2].dead = true;
  assert.equal(nameOnBars(playerOverview({ ...world, states }), { expanded: 2 }), null);
  assert.equal(nameOnBars(playerOverview({ ...world, states: null }), { expanded: 2 }), null);
});

test("the top bars distinguish income and expense even when their net rounds to zero", () => {
  const { income, expense } = resourceFigures(stock(517.5, 1151, 8.4375, 8.125));
  assert.deepEqual([income, expense], ["+8.4/s", "−8.1/s"]);
});

test("the top bars' line has what is left of the income", () => {
  const net = (income, expense) => resourceFigures(stock(0, 1000, income, expense)).net;
  assert.equal(net(8.4, 5.1), "+3.3");
  assert.equal(net(200, 1700), "−1.5k");
  assert.equal(net(2, 2.01), "+0.0");
});

test("the top bars keep the first minutes' rates to a tenth, whole ones too", () => {
  const { income, expense } = resourceFigures(stock(0, 1000, 2, 1.31));
  assert.deepEqual([income, expense], ["+2.0/s", "−1.3/s"]);
  assert.equal(resourceFigures(stock(0, 1000, 99.96)).income, "+100/s");
});

test("the amount stored keeps its width as its digits change", () => {
  const texts = [7, 98, 517.5, 1000].map((n) => resourceFigures(stock(n, 1000)).stored);
  assert.deepEqual(texts, [
    "\u2007\u2007\u20077 / 1000",
    "\u2007\u200798 / 1000",
    "\u2007518 / 1000",
    "1000 / 1000",
  ]);
});
