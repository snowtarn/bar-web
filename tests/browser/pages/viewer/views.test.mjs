import assert from "node:assert/strict";
import { test } from "node:test";
import { battleSpot, densestCell, featurePoints, fieldSpot, unitPoints } from "./views.mjs";

test("finds the cell with the most points and their middle", () => {
  const points = [
    { x: 10, z: 10 },
    { x: 900, z: 900 },
    { x: 950, z: 910 },
    { x: 1000, z: 920 },
  ];
  assert.deepEqual(densestCell(points, 512), { x: 950, z: 910, count: 3 });
});

test("no points, no cell", () => {
  assert.equal(densestCell([], 512), null);
});

test("units well above the ground are not on it", () => {
  const places = [
    [0, 5, 0],
    [0, 300, 0],
  ];
  const viewer = {
    units: { count: 2, id: (i) => i, def: () => 1, position: (id) => places[id] },
    unitDefs: [null, { building: false }],
    groundHeight: () => 0,
    hasModel: () => true,
  };
  assert.deepEqual(
    unitPoints(viewer).map((p) => p.onGround),
    [true, false],
  );
});

test("the battle is the densest spot of projectiles, at their mean height there", () => {
  const shots = [
    [10, 5, 10],
    [900, 20, 900],
    [950, 40, 910],
    [1000, 30, 920],
  ];
  assert.deepEqual(battleSpot(shots), { x: 950, y: 30, z: 910, count: 3 });
  assert.equal(battleSpot([]), null);
});

// A viewer with live features at (x, 0, z) of the given teams (team 3 is Gaia).
function featureViewer(features) {
  return {
    teams: [{ id: 0 }, { id: 3, gaia: true }],
    features: {
      count: features.length,
      id: (i) => i,
      position: (id) => [features[id].x, 0, features[id].z],
      team: (id) => features[id].team,
      def: () => 1,
    },
  };
}

test("the field's spot is the densest cluster of wrecks, not of the map's features", () => {
  const viewer = featureViewer([
    { x: 100, z: 100, team: 3 },
    { x: 110, z: 100, team: 3 },
    { x: 120, z: 100, team: 3 },
    { x: 2000, z: 2000, team: 0 },
  ]);
  assert.equal(featurePoints(viewer).length, 4);
  assert.deepEqual(featurePoints(viewer, true), [{ x: 2000, y: 0, z: 2000, def: 1, team: 0 }]);
  assert.deepEqual(fieldSpot(viewer), { x: 2000, y: 0, z: 2000, count: 1 });
});

test("without wrecks the field's spot is the densest cluster of any features", () => {
  const viewer = featureViewer([
    { x: 100, z: 100, team: 3 },
    { x: 110, z: 100, team: 3 },
  ]);
  assert.deepEqual(fieldSpot(viewer), { x: 105, y: 0, z: 100, count: 2 });
});
