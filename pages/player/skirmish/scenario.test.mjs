import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultDifficulty,
  playableSides,
  scenarioMap,
  scenarioOf,
  scenarioOptions,
  scenarioPath,
  scenarioScript,
  sideMissing,
  switchedOff,
} from "./scenario.mjs";
import { SCENARIO_FILE } from "./scenario-fixture.mjs";

const data = scenarioOf(SCENARIO_FILE);
const script = scenarioScript(data, {
  game: "Beyond All Reason test-1",
  side: "Cortex",
  playerName: "Ann",
});
const decodedOptions = () => JSON.parse(atob(scenarioOptions(data, defaultDifficulty(data))));

test("a scenario's file is at its number in the game", () => {
  assert.equal(scenarioPath("002"), "singleplayer/scenarios/scenario002.lua");
});

test("a scenario whose file returns nil is switched off", () => {
  assert.equal(switchedOff(SCENARIO_FILE), false);
  assert.equal(
    switchedOff(SCENARIO_FILE.replace("return scenariodata", "return nil -- scenariodata")),
    true,
  );
});

test("a file without the fields the script needs is refused by name", () => {
  assert.throws(() => scenarioOf("x = { title = 'A' }"), /no scenarioid/);
});

test("the placeholders of the player, side, map and game are filled", () => {
  for (const line of [
    "Side = Cortex;",
    "Name = Ann;;",
    "mapname = BarR 1.1;",
    "gametype = Beyond All Reason test-1;",
  ])
    assert.ok(script.includes(line), line);
  assert.ok(!script.includes("__PLAYERSIDE__"));
});

test("the default difficulty's handicaps fill the script", () => {
  assert.ok(script.includes("Handicap = 0;"));
  assert.ok(script.includes("Handicap = 5;"));
});

test("unit limits become the script's restrictions, in the order of the names", () => {
  assert.ok(script.includes("NumRestrictions=2;"));
  assert.ok(script.includes("Unit0=armvp;\nLimit0=2;\nUnit1=corvp;\nLimit1=0;\n"));
});

test("the scenario's options travel as base64 json with the version, id and difficulty", () => {
  assert.deepEqual(decodedOptions(), {
    myoption: "dostuff",
    scenarioid: "demo",
    version: "1.0",
    difficulty: "Normal",
  });
  assert.ok(script.includes(`scenariooptions = ${scenarioOptions(data, { name: "Normal" })};`));
});

test("a placeholder the lobby does not know stays as it is", () => {
  const odd = { ...data, startscript: "x = __UNKNOWN__;" };
  assert.equal(
    scenarioScript(odd, { game: "g", side: "Armada", playerName: "p" }),
    "x = __UNKNOWN__;",
  );
});

test("the map's archive name is the content store's: lower case, underscores", () => {
  assert.deepEqual(scenarioMap(data), { name: "BarR 1.1", fileName: "barr_1.1" });
  assert.equal(scenarioMap({ mapfilename: "Pinewood_Derby_V1" }).fileName, "pinewood_derby_v1");
});

test("the rule gives the archive names BAR's map host has for the scenarios' maps", () => {
  const host = {
    Supreme_Crossing_V1: "supreme_crossing_v1",
    "SpeedMetal BAR V2": "speedmetal_bar_v2",
    "Comet Catcher Remake 1.8": "comet_catcher_remake_1.8",
    "Neurope_Remake 4.2": "neurope_remake_4.2",
    "Death Valley v1": "death_valley_v1",
  };
  for (const [name, fileName] of Object.entries(host))
    assert.equal(scenarioMap({ mapfilename: name }).fileName, fileName);
});

test("the sides to play leave out Random", () => {
  assert.deepEqual(playableSides(data), ["Armada", "Cortex"]);
});

test("the script turns BAR's draft spawn order off, so that the player's start is accepted", () => {
  const script = scenarioScript(scenarioOf(SCENARIO_FILE), {
    game: "G",
    side: "Armada",
    playerName: "Ann",
  });
  assert.match(script, /\[modoptions\]\s*\{\s*draft_mode = disabled;/);
});

test("a faction a scenario does not have says so, before one is picked all are open", () => {
  const data = { allowedsides: ["Armada"] };
  assert.equal(sideMissing(data, "cortex"), "Not in this scenario.");
  assert.equal(sideMissing(data, "armada"), null);
  assert.equal(sideMissing(data, "random"), null);
  assert.equal(sideMissing(undefined, "cortex"), null);
});
