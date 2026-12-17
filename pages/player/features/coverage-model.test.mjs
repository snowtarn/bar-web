import assert from "node:assert/strict";
import { test } from "node:test";
import { coverageShapes, isLongRadar, LONG_RADAR, LOOK } from "./coverage-model.mjs";

// Definitions: 1 a radar tower (building, radar 2100), 2 a small radar (building, 800),
// 3 a jammer tower, 4 a mobile jammer, 5 a tank.
const DEFS = [
  undefined,
  { building: true, radar: 2100 },
  { building: true, radar: 800 },
  { building: true, jammer: 900 },
  { building: false, jammer: 300 },
  { building: false },
];
const sensorsOf = (def) => {
  const d = DEFS[def];
  return d ? { radar: d.radar ?? 0, jammer: d.jammer ?? 0 } : null;
};

// `units`: [id, def, team, built]; teams 0 and 1 are of ally team 0 (shown), team 2 of ally team 1.
function worldOf(units, selection = []) {
  const byId = new Map(units.map((u) => [u[0], u]));
  return {
    units: {
      count: units.length,
      id: (i) => units[i][0],
      def: (id) => byId.get(id)[1],
      team: (id) => byId.get(id)[2],
      built: (id) => byId.get(id)[3] ?? 1,
    },
    unitDefs: DEFS.map((d) => d ?? {}),
    selection,
    sensorsOf,
    allyOf: (team) => (team === 2 ? 1 : 0),
    shownAlly: 0,
  };
}

const radii = (shapes) => shapes.map((s) => [s.unit, s.rx]);

test("a long radar is a building with the range of a radar tower", () => {
  assert.equal(isLongRadar({ radar: LONG_RADAR }), true);
  assert.equal(isLongRadar({ radar: 800 }), false);
  assert.equal(isLongRadar(null), false);
});

test("no radar cover is shown while no radar is selected or placed", () => {
  const shapes = coverageShapes(worldOf([[10, 1, 0]]));
  assert.deepEqual(shapes, []);
});

test("with a radar selected, every ally radar is shown, the selected one brighter", () => {
  const world = worldOf(
    [
      [10, 1, 0],
      [11, 1, 1],
    ],
    [10],
  );
  const [selected, other] = coverageShapes(world);
  assert.deepEqual(radii([selected, other]), [
    [10, 2100],
    [11, 2100],
  ]);
  assert.equal(selected.fill, LOOK.radar.fill);
  assert.equal(other.fill, LOOK.alliedRadar.fill);
});

test("an enemy radar, a small radar and one still being built are not shown", () => {
  const world = worldOf(
    [
      [10, 1, 0],
      [11, 1, 2],
      [12, 2, 0],
      [13, 1, 0, 0.4],
    ],
    [10],
  );
  assert.deepEqual(radii(coverageShapes(world)), [[10, 2100]]);
});

test("two units selected do not preview a radar", () => {
  const world = worldOf(
    [
      [10, 1, 0],
      [11, 1, 0],
    ],
    [10, 11],
  );
  assert.deepEqual(coverageShapes(world), []);
});

test("placing a radar shows it at the cursor, with the ally radars", () => {
  const world = worldOf([[10, 1, 0]]);
  const shapes = coverageShapes(world, { def: 1, x: 300, z: 400 });
  assert.deepEqual(radii(shapes), [
    [10, 2100],
    [-1, 2100],
  ]);
  assert.deepEqual([shapes[1].x, shapes[1].z], [300, 400]);
});

test("jammers are always shown: the ally's, mobile ones too, and the enemy's in another colour", () => {
  const world = worldOf([
    [10, 3, 0],
    [11, 4, 1],
    [12, 3, 2],
  ]);
  const shapes = coverageShapes(world);
  assert.deepEqual(radii(shapes), [
    [10, 900],
    [11, 300],
    [12, 900],
  ]);
  assert.deepEqual(
    shapes.map((s) => s.fill),
    [LOOK.jammer.fill, LOOK.jammer.fill, LOOK.enemyJammer.fill],
  );
});

test("placing a jammer shows its cover and no radar cover", () => {
  const world = worldOf([[10, 1, 0]]);
  assert.deepEqual(radii(coverageShapes(world, { def: 3, x: 5, z: 6 })), [[-1, 900]]);
});
