import assert from "node:assert/strict";
import { test } from "node:test";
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
  o.build({ mirror, shown: () => shown, colourOf: () => TEAM }, 1);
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
