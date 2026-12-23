import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../../../renderer/ts/scene/dist/index.js";
import {
  attackRings,
  classRings,
  defenceRings,
  defenceRingsOf,
  defRanges,
  defSensors,
  LOOK,
  MAX_SELECTED_RINGS,
  onMap,
  selectedRings,
  sensorRings,
  sideOf,
  targetClassOf,
  weaponRanges,
} from "./range-model.mjs";

const unitDefs = [
  { id: 1, present: true, name: "armpw" },
  { id: 2, present: true, name: "armpw_scav" },
  { id: 3, present: true, name: "armsub" },
];

const weapon = (name, range, kind = ShotKind.Cannon, extra = {}) => ({
  present: true,
  harmless: false,
  name,
  range,
  kind,
  ...extra,
});

test("a unit's range is its longest weapon's", () => {
  const ranges = weaponRanges(unitDefs, [weapon("armpw_emg", 180), weapon("armpw_gun", 300)]);
  assert.deepEqual(ranges.get(1), { ground: 300, water: 0 });
});

test("a weapon goes to the longest unit name that fits", () => {
  const ranges = weaponRanges(unitDefs, [weapon("armpw_scav_emg", 90)]);
  assert.equal(ranges.has(1), false);
  assert.equal(ranges.get(2)?.ground, 90);
});

test("torpedoes are a range under water", () => {
  const ranges = weaponRanges(unitDefs, [weapon("armsub_torpedo", 500, ShotKind.Torpedo)]);
  assert.deepEqual(ranges.get(3), { ground: 0, water: 500 });
});

test("bombs, harmless weapons and weapons of no unit give no range", () => {
  const ranges = weaponRanges(unitDefs, [
    weapon("armpw_bomb", 100, ShotKind.Bomb),
    weapon("armpw_step", 100, ShotKind.Cannon, { harmless: true }),
    weapon("unknown_gun", 100),
  ]);
  assert.equal(ranges.size, 0);
});

test("attack and defence rings follow the unit, in their own colours", () => {
  const [attack] = attackRings(7, { ground: 300, water: 0 });
  assert.deepEqual([attack.unit, attack.radius, attack.colour], [7, 300, LOOK.attack.colour]);
  const [defence] = defenceRings(8, { ground: 600, water: 0 });
  assert.equal(defence.colour, LOOK.defence.colour);
});

test("a unit with both ranges has a ring for each", () => {
  assert.equal(attackRings(1, { ground: 100, water: 200 }).length, 2);
});

test("a sensor ring needs the widget's least range", () => {
  const rings = sensorRings(1, { radar: 400, sonar: 200, los: 90, jammer: 300 });
  assert.deepEqual(
    rings.map((r) => r.radius),
    [200, 300],
  );
});

test("a team is an ally only of the ally team shown", () => {
  assert.equal(sideOf(1, 1), "ally");
  assert.equal(sideOf(2, 1), "enemy");
  assert.equal(sideOf(1, -1), "enemy");
});

// A world of units {id, def, team, built}, a selection and the definitions' ranges: def 0 a
// mobile unit, 1 a laser tower, 2 an anti-air tower, 3 an anti-nuke (as a guess sees it: its
// rockets' reach), 4 a long-range plasma cannon.
function world({ units, selection = [], sensors = {}, shownAlly = 0, hidden = [] }) {
  const byId = new Map(units.map((u) => [u.id, u]));
  return {
    units: {
      count: units.length,
      id: (i) => units[i].id,
      def: (id) => byId.get(id).def,
      team: (id) => byId.get(id).team,
      built: (id) => byId.get(id).built ?? 1,
    },
    unitDefs: [
      { name: "armpw" },
      { name: "armllt" },
      { name: "armrl" },
      { name: "armamd" },
      { name: "armbrtha" },
    ],
    ranges: new Map([
      [0, { ground: 300, water: 0 }],
      [1, { ground: 600, water: 0 }],
      [2, { ground: 765, water: 0 }],
      [3, { ground: 72000, water: 0 }],
      [4, { ground: 4650, water: 0 }],
    ]),
    selection,
    sensorsOf: (def) => sensors[def] ?? null,
    allyOf: (team) => team,
    shownAlly,
    sees: (id) => !hidden.includes(id),
  };
}

const all = () => true;
const only = (name) => (n) => n === name;

test("the selected units get their attack rings and sensor rings", () => {
  const w = world({
    units: [{ id: 5, def: 0, team: 0 }],
    selection: [5],
    sensors: { 0: { radar: 900 } },
  });
  assert.equal(selectedRings(w, all).length, 2);
  assert.equal(selectedRings(w, only("attackrange")).length, 1);
  assert.equal(selectedRings(w, () => false).length, 0);
});

test("a selected unit without a weapon has no attack ring", () => {
  const w = world({ units: [{ id: 5, def: 5, team: 0 }], selection: [5] });
  assert.deepEqual(selectedRings(w, all), []);
});

test("defence rings: the enemy's by default, the ally's when asked", () => {
  const w = world({
    units: [
      { id: 1, def: 1, team: 0 }, // ours
      { id: 2, def: 1, team: 1 }, // the enemy's
    ],
  });
  assert.deepEqual(
    defenceRingsOf(w, only("defencerange")).map((r) => r.unit),
    [2],
  );
  assert.deepEqual(
    defenceRingsOf(w, only("allydefence")).map((r) => r.unit),
    [1],
  );
});

test("a unit the shown team does not see has no ring", () => {
  const units = [
    { id: 1, def: 1, team: 1 },
    { id: 2, def: 1, team: 1 },
  ];
  const w = world({ units, selection: [1, 2], hidden: [2] });
  assert.deepEqual(
    [...defenceRingsOf(w, all), ...selectedRings(w, all)].map((r) => r.unit),
    [1, 1],
  );
});

test("units not in BAR's defence list and unfinished buildings have no defence ring", () => {
  const w = world({
    units: [
      { id: 1, def: 0, team: 1 },
      { id: 2, def: 1, team: 1, built: 0.5 },
    ],
  });
  assert.deepEqual(defenceRingsOf(w, all), []);
});

// The data source's weapons: {range, type, ground?, air?, water?}.
const gun = (range, extra = {}) => ({ range, type: "Cannon", ground: true, ...extra });

test("a weapon's class: torpedoes under water, aircraft-only and non-ground weapons in the air", () => {
  assert.equal(targetClassOf(gun(300)), "ground");
  assert.equal(targetClassOf(gun(500, { type: "TorpedoLauncher", ground: false })), "water");
  assert.equal(targetClassOf(gun(500, { water: true })), "water");
  assert.equal(targetClassOf(gun(700, { air: true })), "air");
  assert.equal(targetClassOf({ range: 700, type: "MissileLauncher" }), "air");
});

test("the engine's definitions give each class its longest range", () => {
  const units = new Map([
    [
      1,
      { id: 1, weapons: [gun(180), gun(300), gun(900, { air: true }), gun(400, { water: true })] },
    ],
    [2, { id: 2 }],
  ]);
  assert.deepEqual([...defRanges(units)], [[1, { ground: 300, water: 400, air: 900, nuke: 0 }]]);
});

test("an interceptor's ring is what it covers, not how far it reaches", () => {
  const units = new Map([[1, { id: 1, weapons: [gun(72000, { coverage: 2000 })] }]]);
  assert.deepEqual(defRanges(units).get(1), { ground: 0, water: 0, air: 0, nuke: 2000 });
});

test("bombs, shields and weapons with no range give no ring", () => {
  const units = new Map([
    [
      1,
      {
        id: 1,
        weapons: [gun(100, { type: "AircraftBomb" }), gun(200, { type: "Shield" }), gun(0)],
      },
    ],
  ]);
  assert.equal(defRanges(units).size, 0);
});

test("a unit's sensors are its definition's, zero where it has none", () => {
  assert.deepEqual(defSensors({ radar: 1200, los: 400 }), {
    radar: 1200,
    sonar: 0,
    jammer: 0,
    los: 400,
  });
});

test("an anti-air range is a ring of its own colour", () => {
  const rings = attackRings(7, { ground: 300, water: 0, air: 800 });
  assert.deepEqual(
    rings.map((r) => [r.radius, r.colour]),
    [
      [300, LOOK.attack.colour],
      [800, LOOK.air.colour],
    ],
  );
});

test("an enemy defence's anti-air ring fades farther out than a unit's", () => {
  const range = { ground: 0, water: 0, air: 1500 };
  assert.deepEqual(defenceRings(1, range)[0].fade, [3200, 8000]);
  assert.deepEqual(attackRings(1, range)[0].fade, [2000, 5000]);
});

test("a sensor ring's opacity is the player's factor of its alpha, at most 1", () => {
  const alpha = (factor) => sensorRings(1, { radar: 900 }, () => factor)[0].colour[3];
  assert.equal(alpha(1), LOOK.radar.colour[3]);
  assert.ok(Math.abs(alpha(0.5) - LOOK.radar.colour[3] / 2) < 1e-9);
  assert.equal(alpha(5), 1);
});

test("defence rings can be left out by what they shoot at", () => {
  const w = world({
    units: [
      { id: 1, def: 1, team: 1 },
      { id: 2, def: 2, team: 1 },
    ],
  });
  const against = (kindOn) => defenceRingsOf(w, all, kindOn).map((r) => r.against);
  assert.deepEqual(against(), ["ground", "air"]);
  assert.deepEqual(
    against((side, kind) => kind === "air"),
    ["air"],
  );
  assert.deepEqual(
    against((side) => side === "ally"),
    [],
  );
});

const radii = (rings) => rings.map((r) => [r.radius, r.look]);

test("an anti-air tower's ring is an anti-air ring, even where a guess knows only its range", () => {
  assert.deepEqual(radii(classRings(1, { ground: 765, water: 0 }, ["air"])), [
    [765, LOOK.defenceAir],
  ]);
});

test("an anti-nuke's defence ring is what it covers, not how far its rockets fly", () => {
  const w = world({ units: [{ id: 3, def: 3, team: 1 }] });
  assert.deepEqual(radii(defenceRingsOf(w, all)), [[2000, LOOK.nuke]]);
});

test("with the engine's definitions an anti-nuke's cover is the engine's", () => {
  const w = world({ units: [{ id: 3, def: 3, team: 1 }] });
  w.ranges.set(3, { ground: 0, water: 0, air: 0, nuke: 2100 });
  assert.deepEqual(radii(defenceRingsOf(w, all)), [[2100, LOOK.nuke]]);
});

test("a long-range plasma cannon has no defence ring, as in BAR", () => {
  const w = world({ units: [{ id: 4, def: 4, team: 1 }] });
  assert.deepEqual(defenceRingsOf(w, all), []);
});

test("a cannon's ring is merged apart from the other ground rings", () => {
  assert.equal(classRings(1, { ground: 650, water: 0 }, ["cannon"])[0].look, LOOK.cannon);
});

test("a weapon class a unit has more than once gives one ring", () => {
  assert.equal(classRings(1, { ground: 650, water: 0 }, ["ground", "ground"]).length, 1);
});

test("a ring wider than the map is left out", () => {
  const rings = [{ radius: 600 }, { radius: 32000 }];
  assert.deepEqual(onMap(rings, 15000), [{ radius: 600 }]);
});

test("only BAR's number of selected units get rings", () => {
  const many = Array.from({ length: MAX_SELECTED_RINGS + 5 }, (_, i) => ({
    id: i,
    def: 0,
    team: 0,
  }));
  const w = world({ units: many, selection: many.map((u) => u.id) });
  assert.equal(selectedRings(w, only("attackrange")).length, MAX_SELECTED_RINGS);
});
