import assert from "node:assert/strict";
import { test } from "node:test";
import { PALETTE_FLOATS, PaletteStore } from "../models/palette-store.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { frameOf, type TestUnit } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { ORB_FLOATS, Orbs, type OrbTable } from "./orbs.ts";

const REACTOR = 1;
const JUNO = 2;
const SCAVENGER = 3;
const TANK = 4;
const NAMES = ["", "corfus", "armjuno", "corfus_scav", "armstump"];
const TABLE: OrbTable = {
  corfus: [0, 50, 0, 23],
  armjuno: [0, 70, 0, 13, 0.9, 0.9, 1, 0.8, 0.2, 0.2],
};
const TEAM = [1, 0, 0.4];

function orbs(): Orbs {
  const o = new Orbs();
  o.setTable(TABLE);
  o.setDefs(NAMES.map((name) => ({ name }) as UnitDefInfo));
  return o;
}

function mirrorOf(units: TestUnit[]): UnitMirror {
  const mirror = new UnitMirror(1024);
  mirror.apply(frameOf(1, units));
  return mirror;
}

// The orb of one unit at height 100, by its three vectors.
function orbOf(unit: Partial<TestUnit> = {}, shown = true) {
  const mirror = mirrorOf([{ id: 0, def: REACTOR, x: 0, y: 100, ...unit }]);
  const o = orbs();
  o.build(
    {
      mirror,
      poses: { baseOf: () => -1 },
      palette: new PaletteStore(1),
      shown: () => shown,
      colourOf: () => TEAM,
    },
    1,
  );
  const v = [...o.data.subarray(0, o.count * ORB_FLOATS)].map((x) => Math.round(x * 100) / 100);
  return v.length
    ? { place: v.slice(0, 4), rim: v.slice(4, 7), damage: v[7], heart: v.slice(8, 11) }
    : undefined;
}

test("an orb is at its place in the unit, in the team's colour", () => {
  assert.deepEqual(orbOf(), {
    place: [0, 150, 0, 23],
    rim: [0.75, 0.3, 0.48],
    damage: 0,
    heart: [0.5, 0, 0.2],
  });
});

test("an orb with colours of its own has those", () => {
  const juno = orbOf({ def: JUNO });
  assert.deepEqual(
    [juno?.rim, juno?.heart],
    [
      [0.9, 0.9, 1],
      [0.8, 0.2, 0.2],
    ],
  );
});

test("it knows how damaged its unit is", () => {
  const half = 32768;
  assert.equal(orbOf({ health: half })?.damage, 0.5);
});

test("a scavengers' unit has the orb of the unit it is made from", () => {
  assert.deepEqual(orbOf({ def: SCAVENGER }), orbOf());
});

test("a unit without an orb, not shown or still being built has none", () => {
  assert.equal(orbOf({ def: TANK }), undefined);
  assert.equal(orbOf({}, false), undefined);
  assert.equal(orbOf({ built: 30000 }), undefined);
});

test("there is room for every orb of the units there are", () => {
  const o = orbs();
  o.reserveFor(mirrorOf(Array.from({ length: 600 }, (_, id) => ({ id, def: REACTOR, x: 0 }))));
  assert.ok(o.data.length >= 600 * ORB_FLOATS);
});

function collector({
  alpha = 1,
  shown = true,
  built = 65535,
  name = "corsolar",
  pieces = ["fan", "d1"],
  base = 1,
  hidden = 0,
  modelFirst = false,
} = {}) {
  const o = new Orbs();
  const mirror = mirrorOf([{ id: 2, def: 1, x: 10, y: 50, built }]);
  if (modelFirst) o.modelLoaded(1, pieces);
  o.setDefs([undefined, { name } as UnitDefInfo]);
  if (!modelFirst) o.modelLoaded(1, pieces);
  const palette = new PaletteStore(3);
  const rest = [0, 0, 0, 1, 0, 0, 0, 0];
  const fan = [0, 0, 0, 1, 0, 10, 0, hidden];
  const open = [Math.SQRT1_2, 0, 0, Math.SQRT1_2, 0, 0, 0, 0];
  palette.data.set([...fan, ...fan, ...rest, ...open], PALETTE_FLOATS);
  o.build(
    { mirror, poses: { baseOf: () => base }, palette, shown: () => shown, colourOf: () => TEAM },
    alpha,
  );
  return [...o.data.subarray(0, o.count * ORB_FLOATS)].map((v) => Math.round(v * 1000) / 1000);
}

test("a collector's glow follows its fan and its panel's opening angle, also in reverse", () => {
  assert.deepEqual(collector(), [10, 65, 0, 12, 1, 0, 0.4, -1, 0, 0, 0, 0]);
  assert.equal(collector({ alpha: 0.5 })[7], -0.293);
  assert.deepEqual(collector({ alpha: 0 }), []);
  assert.deepEqual(collector({ name: "corsolar_scav" }), collector());
  assert.deepEqual(collector({ modelFirst: true }), collector());
});

test("no solar glow without a visible, finished collector and both known pieces", () => {
  for (const options of [
    { shown: false },
    { built: 30000 },
    { pieces: ["fan"] },
    { pieces: ["d1"] },
    { base: -1 },
    { hidden: 1 },
    { name: "armstump" },
  ])
    assert.deepEqual(collector(options), []);
});

test("a collector model arriving while paused can grow the current frame's orb buffer", () => {
  const o = new Orbs();
  const mirror = mirrorOf(Array.from({ length: 600 }, (_, id) => ({ id, def: 1, x: 0 })));
  o.setDefs([undefined, { name: "corsolar" } as UnitDefInfo]);
  o.reserveFor(mirror);
  assert.equal(o.modelLoaded(1, ["d1"]), false);
  assert.equal(o.modelLoaded(1, ["d1", "fan"]), true);
  o.reserveFor(mirror);
  assert.ok(o.data.length >= 600 * ORB_FLOATS);
});
