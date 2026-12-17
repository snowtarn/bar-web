import assert from "node:assert/strict";
import { test } from "node:test";
import { placementRings, pointerPlace } from "./placement-rings.mjs";
import { LOOK } from "./range-model.mjs";

const radii = (rings) => rings.map((r) => r.radius);

test("a turret's weapon rings are drawn round the place in the defence colours", () => {
  const rings = placementRings({ id: 3 }, { ground: 300, water: 0, air: 900 }, [100, 200]);
  assert.deepEqual(radii(rings), [300, 900]);
  assert.deepEqual(
    rings.map((r) => [r.unit, r.x, r.z]),
    [
      [-1, 100, 200],
      [-1, 100, 200],
    ],
  );
  assert.equal(rings[0].colour, LOOK.defence.colour);
});

test("a radar shows its sensors when it can be switched on, as the engine draws them", () => {
  const radar = { radar: 2100, sonar: 0, jammer: 0, sensorsSwitch: true };
  assert.deepEqual(radii(placementRings(radar, null, [0, 0])), [2100]);
  assert.deepEqual(radii(placementRings({ ...radar, sensorsSwitch: undefined }, null, [0, 0])), []);
});

test("a nano turret shows its build range, a shield its radius, a mine its blast", () => {
  const nano = { buildDistance: 400 };
  assert.deepEqual(radii(placementRings(nano, null, [0, 0])), [400]);
  assert.deepEqual(radii(placementRings({ ...nano, canMove: true }, null, [0, 0])), []);
  const shield = { weapons: [{ range: 350, shieldRadius: 350 }] };
  assert.deepEqual(radii(placementRings(shield, null, [0, 0])), [350]);
  assert.deepEqual(radii(placementRings({ kamikaze: 80 }, null, [0, 0])), [80]);
});

test("nothing is drawn without a unit or a place", () => {
  assert.deepEqual(placementRings(null, { ground: 300 }, [0, 0]), []);
  assert.deepEqual(placementRings({ buildDistance: 400 }, null, null), []);
});

test("the pointer's place is the one of a line nearest the pointer", () => {
  const builds = [
    { x: 0, z: 0 },
    { x: 32, z: 0 },
    { x: 64, z: 0 },
  ];
  assert.deepEqual(pointerPlace(builds, [60, 5, 4]), [64, 0]);
  assert.equal(pointerPlace([], [0, 0, 0]), null);
});
