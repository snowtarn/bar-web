import assert from "node:assert/strict";
import { test } from "node:test";
import { candidatePaths, createSensorLookup, parseSensors, tableSensors } from "./sensor-defs.mjs";

const RADAR_FILE = `return {
\tarmrad = {
\t\tradardistance = 2100,
\t\tsightdistance = 680,
\t\tweapondefs = {
\t\t\tfoo = {
\t\t\t\trange = 430,
\t\t\t},
\t\t},
\t},
}`;

test("the sensor ranges are read from a unit's own fields", () => {
  assert.deepEqual(parseSensors(RADAR_FILE), { radar: 2100, los: 680 });
});

test("a jammer and a sonar are read by their fields", () => {
  const text = "\t\tradardistancejam = 500,\n\t\tsonardistance = 1200,\n";
  assert.deepEqual(parseSensors(text), { jammer: 500, sonar: 1200 });
});

test("a field of a weapon (deeper) is not a sensor", () => {
  assert.deepEqual(parseSensors("\t\t\t\tradardistance = 9,\n"), {});
});

test("the paths of an Armada unit are in the Armada folders", () => {
  const paths = candidatePaths("armrad");
  assert.ok(paths.includes("units/armbuildings/landutil/armrad.lua"));
  assert.ok(paths.includes("units/armbots/t2/armrad.lua"));
});

test("a unit of another faction has no path to look in", () => {
  assert.deepEqual(candidatePaths("legcom"), []);
});

test("the table has every faction's units, a scavenger copy its original's", () => {
  assert.deepEqual(tableSensors("armrad"), { radar: 2100, los: 680 });
  assert.deepEqual(tableSensors("legrad"), { radar: 2100, los: 680 });
  assert.deepEqual(tableSensors("legrad_scav"), tableSensors("legrad"));
  assert.equal(tableSensors("nosuchunit"), null);
});

test("a unit in the table is answered at once, without reading the game", () => {
  const read = async () => assert.fail("no read for a unit in the table");
  const lookup = createSensorLookup(read, () => [{ name: "legrad" }]);
  assert.deepEqual(lookup.sensors(0), { radar: 2100, los: 680 });
});

test("a lookup reads a definition once and answers from then on", async () => {
  const asked = [];
  const read = async (path) => {
    asked.push(path);
    return path.endsWith("armbuildings/landutil/armnewrad.lua")
      ? new TextEncoder().encode(RADAR_FILE)
      : null;
  };
  const lookup = createSensorLookup(read, () => [{ name: "armnewrad" }]);
  assert.equal(lookup.sensors(0), null, "not read yet");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(lookup.sensors(0), { radar: 2100, los: 680 });
  const reads = asked.length;
  lookup.sensors(0);
  assert.equal(asked.length, reads);
});
