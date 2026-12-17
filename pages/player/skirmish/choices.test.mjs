import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addressChoicesFrom,
  BARB_JOB_THREADS,
  choicesFrom,
  DEFAULT_CHOICES,
  NO_SCENARIO,
  rememberChoices,
  SCENARIOS,
  setupOf,
} from "./choices.mjs";
import { MAPS } from "./maps.mjs";
import { scenarioOf } from "./scenario.mjs";
import { SCENARIO_FILE } from "./scenario-fixture.mjs";
import { startScriptOf } from "./setup.mjs";
import { presetSlots } from "./teams.mjs";

// A storage that keeps what is set, as localStorage does.
function fakeStorage(items = {}) {
  const kept = new Map(Object.entries(items));
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
}

const choicesOf = (query, storage = fakeStorage()) =>
  choicesFrom(new URLSearchParams(query), storage);
const withChoice = (fields) => ({ ...DEFAULT_CHOICES, ...fields });
// A roster slot: SimpleAI on Cortex in team 1, with `fields` changed.
const slot = (fields) => ({ team: 1, ai: "simpleai", faction: "cortex", ...fields });

test("without an address or a memory the choices are the old fixed setup's", () => {
  assert.deepEqual(choicesOf(""), {
    faction: "armada",
    map: "pinewood",
    scenario: NO_SCENARIO,
    teams: [{ team: 1, ai: "simpleai", faction: "cortex" }],
  });
});

test("the address presets each choice", () => {
  assert.deepEqual(
    choicesOf("faction=legion&enemy=random&map=avalanche&ai=barb-hard&scenario=002"),
    {
      faction: "legion",
      map: "avalanche",
      teams: [{ team: 1, ai: "barb-hard", faction: "random" }],
      scenario: "002",
    },
  );
});

const aiOf = (query) => choicesOf(query).teams[0].ai;

test("difficulty= names the opponent by its label in the setup card", () => {
  assert.equal(aiOf("difficulty=beginner"), "simpleai");
  assert.equal(aiOf("difficulty=hard"), "barb-hard");
  assert.equal(aiOf("difficulty=Expert"), "barb-expert");
});

test("an unknown difficulty counts as absent, and one beats ai=", () => {
  assert.equal(aiOf("difficulty=godlike"), "simpleai");
  assert.equal(aiOf("ai=barb-easy&difficulty=medium"), "barb-medium");
});

test("an unknown value in the address counts as absent", () => {
  assert.deepEqual(choicesOf("faction=sith&map=moon"), DEFAULT_CHOICES);
});

test("the last choice is remembered, and the address wins over it", () => {
  const storage = fakeStorage();
  rememberChoices(withChoice({ faction: "legion", map: "great-divide" }), storage);
  assert.deepEqual(choicesOf("", storage), withChoice({ faction: "legion", map: "great-divide" }));
  assert.deepEqual(choicesOf("", storage).teams, DEFAULT_CHOICES.teams);
  assert.equal(choicesOf("faction=cortex", storage).faction, "cortex");
});

// The largest map is Supreme Isthmus (138 MiB), BAR's main 8v8 map; the card shows each size.
const MAX_MAP_MB = 140;

test("each map names an archive of the content store and a size within the limit", () => {
  for (const map of MAPS)
    assert.ok(map.mb <= MAX_MAP_MB && map.fileName === map.fileName.toLowerCase(), map.key);
});

test("each faction choice makes the side in the script", () => {
  for (const [choice, side] of [
    ["armada", "Armada"],
    ["cortex", "Cortex"],
    ["legion", "Legion"],
  ]) {
    const script = startScriptOf(
      setupOf(withChoice({ faction: choice, teams: [slot({ faction: choice })] })),
    );
    assert.equal(script.match(/side=\w+/g).join(), `side=${side},side=${side}`);
  }
});

test("the map choice makes the script's map", () => {
  const script = startScriptOf(setupOf(withChoice({ map: "avalanche" })));
  assert.ok(script.includes("mapname=Avalanche 3.4;"));
});

test("a random faction is drawn from the three, for each side on its own", () => {
  const draws = [0, 0.99];
  const teams = [slot({ faction: "random" })];
  const setup = setupOf(withChoice({ faction: "random", teams }), () => draws.shift());
  assert.deepEqual([setup.faction, setup.ais[0].faction], ["Armada", "Legion"]);
});

test("a scenario is chosen by the address only, and not remembered", () => {
  const storage = fakeStorage();
  rememberChoices(withChoice({ scenario: "002" }), storage);
  assert.equal(choicesOf("", storage).scenario, NO_SCENARIO);
  assert.equal(choicesOf("scenario=999", storage).scenario, NO_SCENARIO);
  assert.ok(SCENARIOS.includes(choicesOf("scenario=002", storage).scenario));
});

const scenarios = { demo: scenarioOf(SCENARIO_FILE) };
const scenarioChoice = (fields) => withChoice({ scenario: "demo", ...fields });

test("a scenario's setup has the scenario's map and the player's side", () => {
  const setup = setupOf(scenarioChoice({ faction: "cortex" }), Math.random, { scenarios });
  assert.deepEqual(setup.map, { name: "BarR 1.1", fileName: "barr_1.1" });
  assert.equal(setup.faction, "Cortex");
  assert.equal(setup.scenario.id, "demo");
  assert.ok(startScriptOf(setup).includes("Side = Cortex;"));
});

test("a side the scenario does not allow, or random, is drawn from its sides", () => {
  const draw = (faction, random) =>
    setupOf(scenarioChoice({ faction }), () => random, { scenarios }).faction;
  assert.equal(draw("legion", 0), "Armada");
  assert.equal(draw("random", 0.99), "Cortex");
});

test("a scenario that was not loaded is refused by number", () => {
  assert.throws(() => setupOf(scenarioChoice({ scenario: "002" }), Math.random), /scenario 002/);
});

const addressOf = (query) => addressChoicesFrom(new URLSearchParams(query));

test("SimpleAI is the Beginner opponent, with no BARb options", () => {
  assert.deepEqual(setupOf(DEFAULT_CHOICES).ais, [
    { ai: "SimpleAI", faction: "Cortex", allyTeam: 1 },
  ]);
});

test("a BARb opponent plays the lobby's profile with the browser's job threads", () => {
  const [opponent] = setupOf(withChoice({ teams: [slot({ ai: "barb-expert" })] })).ais;
  assert.deepEqual(opponent, {
    ai: "BARb",
    profile: "hard_aggressive",
    jobThreads: BARB_JOB_THREADS,
    faction: "Cortex",
    allyTeam: 1,
  });
});

test("the address can have an AI play your team, and set BARb's job threads", () => {
  const setup = setupOf(withChoice({ teams: [slot({ ai: "barb-hard" })] }), Math.random, {
    address: addressOf("player=barb-medium&barbthreads=4"),
  });
  assert.deepEqual(setup.playerAi, { ai: "BARb", profile: "medium", jobThreads: 4 });
  assert.equal(setup.ais[0].jobThreads, 4);
});

test("without player= you play your team", () => {
  assert.equal(
    setupOf(DEFAULT_CHOICES, Math.random, { address: addressOf("") }).playerAi,
    undefined,
  );
});

test("an unknown player AI or thread count in the address is refused", () => {
  assert.throws(() => addressOf("player=kaik"), /player=kaik/);
  assert.throws(() => addressOf("barbthreads=0"), /barbthreads=0/);
});

test("teams= in the address is a preset or a roster, and the enemy AIs take ai= and enemy=", () => {
  assert.deepEqual(
    choicesOf("teams=2v2&difficulty=hard&enemy=legion").teams.map((s) => [s.team, s.ai, s.faction]),
    [
      [0, "barb-hard", "legion"],
      [1, "barb-hard", "legion"],
      [1, "barb-hard", "legion"],
    ],
  );
  const roster = choicesOf("teams=0:simpleai:armada,1:barb-easy:random&ai=barb-hard").teams;
  assert.deepEqual(
    roster.map((s) => s.ai),
    ["simpleai", "barb-hard"],
  );
});

test("a roster is remembered, and a wrong one in the address counts as absent", () => {
  const storage = fakeStorage();
  rememberChoices(
    withChoice({ teams: [slot({ team: 0 }), slot({ team: 1, ai: "barb-easy" })] }),
    storage,
  );
  assert.equal(choicesOf("", storage).teams.length, 2);
  assert.equal(choicesOf("teams=9:simpleai:cortex", storage).teams.length, 2);
  assert.deepEqual(choicesOf("teams=nonsense").teams, DEFAULT_CHOICES.teams);
});

test("a 2v2's script has an ally on the player's ally team and the enemy's team of two", () => {
  const script = startScriptOf(setupOf(withChoice({ teams: presetSlots("2v2", slot()) })));
  assert.equal(script.match(/allyteam=0/g).length, 2);
  assert.equal(script.match(/allyteam=1/g).length, 2);
});

test("ally teams are numbered without gaps in the setup, whatever numbers the card gave", () => {
  const teams = [slot({ team: 3 }), slot({ team: 1 })];
  const setup = setupOf(withChoice({ map: "comet-catcher", teams }));
  assert.deepEqual(
    setup.ais.map((a) => a.allyTeam),
    [2, 1],
  );
});
