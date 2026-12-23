import assert from "node:assert/strict";
import { test } from "node:test";
import { listedScenarios, SCENARIO_IDS, scenarioInfo } from "./scenario-catalog.mjs";

const table = (fields) => ({
  title: "A Safe Haven",
  mapfilename: "Pinewood_Derby_V1",
  partime: 1200,
  difficulty: 2,
  ...fields,
});

test("the game's scenarios are numbered 001 to 024", () => {
  assert.equal(SCENARIO_IDS.length, 24);
  assert.deepEqual([SCENARIO_IDS[0], SCENARIO_IDS[23]], ["001", "024"]);
});

test("a scenario is told by its title and a line of map, par time and difficulty", () => {
  const info = scenarioInfo(table());
  assert.equal(info.title, "A Safe Haven");
  assert.equal(info.facts, "Pinewood Derby · par 20 min · difficulty 2/10");
});

const RATED = {
  "001": table({ difficulty: 8 }),
  "002": table({ difficulty: 15 }),
  "003": table({ difficulty: 0 }),
  "004": table({ difficulty: 8 }),
};

test("the easiest scenarios are listed first, and the benchmarks not at all", () => {
  assert.deepEqual(listedScenarios(RATED), ["003", "001", "004"]);
});

test("a benchmark the address names is listed", () => {
  assert.deepEqual(listedScenarios(RATED, "002"), ["003", "001", "004", "002"]);
});

test("a map the card does not offer is named as the scenario has it", () => {
  assert.match(
    scenarioInfo(table({ mapfilename: "Lake Carne v2.0.1" })).facts,
    /^Lake Carne v2\.0\.1 /,
  );
});

test("underscores in a map's name show as spaces", () => {
  assert.match(scenarioInfo(table({ mapfilename: "Throne_V8" })).facts, /^Throne V8 /);
});
