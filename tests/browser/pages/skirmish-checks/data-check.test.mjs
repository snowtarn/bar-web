import assert from "node:assert/strict";
import { test } from "node:test";
import { expectedRadii, sampleUnits } from "./data-check.mjs";

const units = new Map([
  [
    1,
    {
      id: 1,
      name: "corak",
      weapons: [{ range: 200, type: "Cannon", ground: true }],
      radar: 0,
      los: 300,
    },
  ],
  [2, { id: 2, name: "corrad", radar: 2200, sonar: 0, los: 500 }],
]);

test("a sample is a unit's definition id, its ranges and its sensors; a name the game lacks is null", () => {
  const samples = sampleUnits(units, ["corak", "legcom"]);
  assert.deepEqual(samples.corak, {
    id: 1,
    ranges: { ground: 200, water: 0, air: 0, nuke: 0 },
    sensors: { radar: 0, sonar: 0, jammer: 0, los: 300 },
  });
  assert.equal(samples.legcom, null);
});

test("the radii a unit's rings should have: its attack ranges, then its sensors", () => {
  const samples = sampleUnits(units, ["corak", "corrad"]);
  assert.deepEqual(expectedRadii(samples.corak), [200, 300]);
  assert.deepEqual(expectedRadii(samples.corrad), [2200, 500]);
  assert.deepEqual(expectedRadii(samples.corak, false), [200]);
});
