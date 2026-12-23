import assert from "node:assert/strict";
import { test } from "node:test";
import { gameName } from "../record/precheck.ts";
import { SCENARIOS, scenarioScript } from "./scenario.ts";

const script = scenarioScript({ units: 650, step: 10, frames: 2400 }, "Game 1", 28452);

test("the script starts BAR's benchmark by its debug commands, and quits at the last frame", () => {
  assert.match(
    script,
    /debugcommands=100:cheat 1\|150:luarules benchmark corak armpw 650 10 2040\|2400:quitforce;/,
  );
});

test("the script names the game and the port, and fixes the random seed", () => {
  assert.equal(gameName(script), "Game 1");
  assert.match(script, /HostPort=28452;/);
  assert.match(script, /FixedRNGSeed=[1-9]\d*;/);
});

test("the large battle has more units than the standard one", () => {
  const { standard, large } = SCENARIOS;
  assert.ok(standard && large && large.units > standard.units);
});
