import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { eventsFromGex } from "./gex-events.mjs";
import { gexSample } from "./gex-sample.mjs";
import { checkedEvents } from "./replay-events.mjs";

const TANK = 1;
const TITAN = 2;
const LAB = 3;
const GANTRY = 4;
const COMMANDER = 5;
const STORK = 6;

const def = (definitionID, definitionName, metalCost, more = {}) => ({
  definitionID,
  definitionName,
  name: definitionName.toUpperCase(),
  metalCost,
  unitGroup: "",
  ...more,
});

const unitDefinitions = [
  def(TANK, "tank", 200),
  def(TITAN, "titan", 13500),
  def(LAB, "lab", 500, { isFactory: true }),
  def(GANTRY, "gantry", 7900, { isFactory: true, unitGroup: "buildert3" }),
  def(COMMANDER, "com", 2700, { isCommander: true }),
  def(STORK, "stork", 68),
];

const convert = (lists) => eventsFromGex({ unitDefinitions, ...lists });

// The unit's internal name in column `c` of each row.
const unitNames = (events, rows, c) => rows.map((row) => events.units[row[c]]?.[0]);

const killed = (definitionID, fields = {}) => ({
  frame: 900,
  unitID: 1,
  teamID: 0,
  definitionID,
  weaponDefinitionID: 5,
  killedX: 100.4,
  killedZ: 200.6,
  ...fields,
});

const created = (definitionID, fields = {}) => ({
  frame: 300,
  completed: 600,
  unitID: 1,
  teamID: 0,
  definitionID,
  unitX: 10,
  unitZ: 20,
  ...fields,
});

const given = (definitionID, fields = {}) => ({
  frame: 900,
  unitID: 1,
  teamID: 0,
  newTeamID: 1,
  definitionID,
  unitX: 10,
  unitZ: 20,
  ...fields,
});

test("an answer without lists gives an empty file", () => {
  const events = eventsFromGex({});
  assert.deepEqual([events.units, events.lost, events.fights], [[], [], []]);
  assert.notEqual(checkedEvents(events), null);
});

test("a dear loss is a row with its place and who did it", () => {
  const kill = killed(TITAN, { attackerTeam: 3, attackerDefinitionID: TANK });
  const events = convert({ unitsKilled: [kill] });
  assert.deepEqual(events.lost, [[900, 0, 0, 100, 201, 3, 1]]);
  assert.deepEqual(events.units[0], ["titan", "TITAN", 13500, "", 0]);
});

test("a cheap loss alone is no row", () => {
  assert.deepEqual(convert({ unitsKilled: [killed(TANK)] }).lost, []);
});

test("cheap losses together are a fight with each team's share", () => {
  const unitsKilled = Array.from({ length: 10 }, (_, i) =>
    killed(TANK, { unitID: i, frame: 900 + i, teamID: i < 6 ? 0 : 1 }),
  );
  const [[first, last, x, z, teams]] = convert({ unitsKilled }).fights;
  assert.deepEqual([first, last, x, z], [900, 909, 100, 201]);
  assert.deepEqual(teams, [
    [0, 6, 1200],
    [1, 4, 800],
  ]);
});

test("what was reclaimed or removed by the game is no loss", () => {
  const unitsKilled = [-12, -21].map((weaponDefinitionID) => killed(TITAN, { weaponDefinitionID }));
  assert.deepEqual(convert({ unitsKilled }).lost, []);
});

test("a unit that was never finished is neither built nor lost", () => {
  const events = convert({
    unitsCreated: [created(TITAN, { completed: 0 }), created(TITAN, { unitID: 2 })],
    unitsKilled: [killed(TITAN)],
  });
  assert.deepEqual(events.lost, []);
  assert.equal(events.built.length, 1);
});

test("a commander there from the start is whole", () => {
  const unitsCreated = [
    created(COMMANDER, { frame: 0, completed: 0 }),
    created(TANK, { unitID: 2 }),
  ];
  const events = convert({ unitsCreated, unitsKilled: [killed(COMMANDER)] });
  assert.deepEqual(unitNames(events, events.lost, 2), ["com"]);
  assert.deepEqual(events.built, []);
});

test("each player's first factory is a row, the second is not", () => {
  const unitsCreated = [
    created(LAB),
    created(LAB, { completed: 700 }),
    created(LAB, { completed: 800, teamID: 1 }),
  ];
  assert.deepEqual(convert({ unitsCreated }).built, [
    [600, 0, 0, 10, 20, "factory"],
    [800, 1, 0, 10, 20, "factory"],
  ]);
});

test("a unit has the tier of the factory that made it", () => {
  const factoryUnitCreated = [{ definitionID: TITAN, factoryDefinitionID: GANTRY }];
  const events = convert({ unitsCreated: [created(TITAN)], factoryUnitCreated });
  assert.equal(events.units[0][4], 3);
  assert.equal(events.built[0][5], "tier3-unit");
});

test("gifts to one player within ten seconds are one row with the dearest unit", () => {
  const unitsGiven = [
    given(TANK),
    given(TITAN, { frame: 1000 }),
    given(TANK, { frame: 1000, newTeamID: 2 }),
    given(TANK, { frame: 1300 }),
  ];
  const events = convert({ unitsGiven });
  assert.deepEqual(
    events.given.map(([frame, from, to, , , units, metal]) => [frame, from, to, units, metal]),
    [
      [900, 0, 1, 2, 13700],
      [1000, 0, 2, 1, 200],
      [1300, 0, 1, 1, 200],
    ],
  );
  assert.deepEqual(unitNames(events, events.given, 7), ["titan", "tank", "tank"]);
});

test("the list that repeats the gifts is not read", () => {
  const unitsTaken = [given(TITAN, { newTeamID: null })];
  assert.deepEqual(convert({ unitsTaken }).given, []);
});

const ride = (frame, x, fields = {}) => ({
  ...{ frame, unitID: 1, teamID: 4, definitionID: COMMANDER, transportUnitID: 9 },
  ...{ unitX: x, unitZ: x, ...fields },
});
const stork = created(STORK, { unitID: 9 });

test("a transport's load and drop are one row", () => {
  const events = convert({
    unitsCreated: [stork],
    transportLoaded: [ride(1000, 10)],
    transportUnloaded: [ride(1600, 90)],
  });
  assert.deepEqual(events.flown, [[1000, 4, 0, 1, 1, 10, 10, 1600, 90, 90]]);
  assert.deepEqual(unitNames(events, events.flown, 4), ["stork"]);
});

test("a load without a drop does not take the next ride's", () => {
  const events = convert({
    unitsCreated: [stork],
    transportLoaded: [ride(1000, 10), ride(3000, 20)],
    transportUnloaded: [ride(3600, 90)],
  });
  assert.deepEqual(
    events.flown.map((row) => row[7]),
    [undefined, 3600],
  );
});

test("the statistics count a team's losses and keep the last value of one that is out", () => {
  const sample = (frame, teamID, metalProduced) => ({ frame, teamID, metalProduced });
  const teamStats = [sample(0, 0, 0), sample(0, 1, 0), sample(450, 1, 50), sample(900, 0, 99)];
  const { stats } = convert({
    teamStats: teamStats.map((s) => ({ ...s, damageDealt: 0, unitsKilled: 0 })),
    unitsKilled: [killed(TANK, { frame: 460 })],
  });
  assert.deepEqual(stats.frames, [0, 450, 900]);
  assert.deepEqual(stats.teams[0].lost, [0, 0, 1]);
  assert.deepEqual(stats.teams[1].metal, [0, 50, 50]);
});

test("a long game with sixteen players stays under 100 KB compressed", () => {
  const events = eventsFromGex(gexSample({ minutes: 70, players: 16 }));
  assert.ok(gzipSync(JSON.stringify(events)).length < 100_000);
});

test("the made-up game has something in every list", () => {
  const events = eventsFromGex(gexSample());
  for (const list of ["lost", "fights", "built", "given", "flown", "out"])
    assert.ok(events[list].length > 0, list);
});
