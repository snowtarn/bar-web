import assert from "node:assert/strict";
import { test } from "node:test";
import { teamAndWear, teamWearAndUnit, wearOf, wearRule } from "./unit-wear.ts";

const TANK = wearRule("armstump");

test("a unit wears as its health falls", () => {
  assert.equal(wearOf(TANK, 1, 1), 0);
  assert.equal(wearOf(TANK, 0.25, 1), 0.75);
});

test("a building under construction is worn only by what it lost", () => {
  assert.equal(wearOf(TANK, 0.5, 0.5), 0);
  assert.equal(wearOf(TANK, 0.25, 0.5), 0.5);
  assert.equal(wearOf(TANK, 0, 0), 1);
});

test("a scavenger's unit is worn at full health, a raptor never", () => {
  assert.equal(wearOf(wearRule("armstump_scav"), 1, 1), 0.5);
  assert.equal(wearOf(wearRule("raptor_land_swarmer_basic_t1_v1"), 0.1, 1), 0);
});

test("the wear and the pattern are packed above the team, exact as a float", () => {
  assert.equal(teamAndWear(7, 0, 5), 7);
  assert.equal(teamAndWear(7, 1, 5), 7 + 256 * 127 + 65536 * 5);
  const most = teamAndWear(255, 9, 63);
  assert.equal(Math.fround(most), most);
});

test("a unit's own number is packed worn or not, exact as a float", () => {
  assert.equal(teamWearAndUnit(7, 0, 300), 7 + 65536 * 44);
  const most = teamWearAndUnit(255, 9, 255);
  assert.equal(Math.fround(most), most);
});
