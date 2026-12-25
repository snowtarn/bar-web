import assert from "node:assert/strict";
import { test } from "node:test";
import type { UnitDefInfo } from "../reader/records.ts";
import { frameOf, type TestUnit } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { LevelledGround, levelsGround } from "./levelled-ground.ts";
import { TerrainCopy } from "./terrain-copy.ts";

const SIDE = 65; // vertices, 8 elmos apart
const LAB = 1;
const TANK = 2;
const QUARTER_TURN = 16384;
const everywhere = () => true;
const nowhere = () => false;

const def = (name: string, building: boolean) =>
  ({ name, building, footprintX: 32, footprintZ: 16 }) as UnitDefInfo;
const DEFS = [undefined, def("armlab", true), def("armstump", false)];

/** Ground that rises by an elmo from vertex to vertex along x, `raised` in all. */
function hillside(raised = 0) {
  const heights = Float32Array.from({ length: SIDE * SIDE }, (_, i) => (i % SIDE) + raised);
  const terrain = new TerrainCopy(heights, SIDE, SIDE);
  const ground = new LevelledGround(terrain, { heights, width: SIDE, height: SIDE, squareSize: 8 });
  ground.setDefs(DEFS);
  ground.reserve(8);
  return { terrain, ground };
}

/** A lab whose middle is at vertex (20, 20), where the hillside is 20 high. */
const lab = (unit: Partial<TestUnit> = {}): TestUnit => ({
  id: 3,
  def: LAB,
  x: 160,
  y: 20,
  z: 160,
  ...unit,
});

function mirrorOf(...units: TestUnit[]): UnitMirror {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, units));
  return mirror;
}

const row = (terrain: TerrainCopy, z: number, x1: number, x2: number) =>
  [...terrain.heights.subarray(z * SIDE + x1, z * SIDE + x2 + 1)].map((h) => Math.round(h));

test("the footprint is at the building's height, and slopes to the ground three squares out", () => {
  const { terrain, ground } = hillside();
  ground.update(mirrorOf(lab({ y: 26 })), everywhere, []);
  assert.deepEqual(row(terrain, 20, 14, 26), [14, 15, 19, 22, 26, 26, 26, 26, 26, 26, 25, 25, 26]);
  assert.deepEqual(row(terrain, 19, 18, 22), [26, 26, 26, 26, 26]);
  assert.deepEqual(row(terrain, 16, 18, 22), [18, 19, 20, 21, 22]);
});

test("the slope beside a building leaves its neighbour's footprint level", () => {
  const { terrain, ground } = hillside();
  const first = lab({ id: 1, x: 200, y: 25 });
  ground.update(mirrorOf(first), everywhere, []);
  ground.update(mirrorOf(first, lab({ y: 20 })), everywhere, []);
  assert.deepEqual(row(terrain, 20, 18, 27), [20, 20, 20, 20, 20, 25, 25, 25, 25, 25]);
});

test("a building that faces aside has its footprint turned", () => {
  const { terrain, ground } = hillside();
  ground.update(mirrorOf(lab({ heading: QUARTER_TURN })), everywhere, []);
  assert.deepEqual(row(terrain, 18, 19, 21), [20, 20, 20]);
  assert.deepEqual(row(terrain, 22, 19, 21), [20, 20, 20]);
});

test("the copy's readers are told once, of the ground around the building", () => {
  const { terrain, ground } = hillside();
  const mirror = mirrorOf(lab());
  ground.update(mirror, everywhere, []);
  assert.deepEqual(terrain.since(0), [{ x1: 0, z1: 0, x2: 31, z2: 31 }]);
  ground.update(mirror, everywhere, []);
  assert.equal(terrain.revision, 1);
});

for (const [what, unit, raised] of [
  ["a tank", { def: TANK }, 0],
  ["a building carried through the air", { y: 90 }, 0],
  ["a floating building", { y: 0 }, -60],
] as const)
  test(`the ground stays as it is under ${what}`, () => {
    const { terrain, ground } = hillside(raised);
    ground.update(mirrorOf(lab(unit)), everywhere, []);
    assert.equal(terrain.revision, 0);
  });

test("a building carried close over the ground levels it only where it is put down", () => {
  const { terrain, ground } = hillside();
  const mirror = mirrorOf(lab({ y: 90 }));
  mirror.apply(frameOf(2, [lab({ y: 40 })]));
  ground.update(mirror, everywhere, []);
  assert.equal(terrain.revision, 0);
  mirror.apply(frameOf(3, [lab({ y: 40 })]));
  ground.update(mirror, everywhere, []);
  assert.deepEqual(row(terrain, 20, 18, 22), [40, 40, 40, 40, 40]);
});

test("a building out of sight changes the ground once it is seen", () => {
  const { terrain, ground } = hillside();
  const mirror = mirrorOf(lab());
  ground.update(mirror, nowhere, []);
  assert.equal(terrain.revision, 0);
  ground.update(mirror, everywhere, []);
  assert.equal(terrain.revision, 1);
});

for (const [what, rewritten] of [
  ["part of the ground", [{ x1: 18, z1: 18, x2: 22, z2: 22 }]],
  ["the whole map", [{ x1: 0, z1: 0, x2: SIDE - 1, z2: SIDE - 1 }]],
  ["nobody knows what", null],
] as const)
  test(`the ground is levelled again when ${what} was rewritten`, () => {
    const { terrain, ground } = hillside();
    const mirror = mirrorOf(lab());
    ground.update(mirror, everywhere, []);
    terrain.heights.set(hillside().terrain.heights);
    ground.update(mirror, everywhere, rewritten);
    assert.deepEqual(row(terrain, 20, 18, 22), [20, 20, 20, 20, 20]);
  });

test("a restart names the ground to be read again, and levels it anew", () => {
  const { terrain, ground } = hillside();
  ground.update(mirrorOf(lab()), everywhere, []);
  assert.deepEqual(ground.restart(), [{ x1: 0, z1: 0, x2: 31, z2: 31 }]);
  assert.deepEqual(ground.restart(), []);
  ground.update(mirrorOf(lab()), everywhere, []);
  assert.equal(terrain.revision, 2);
});

test("walls, mines and the like follow the slope", () => {
  const levelled = (name: string) => levelsGround(def(name, true));
  for (const name of ["armdrag", "corfort", "cormine4", "legrwall", "armsd", "raptor_hive"])
    assert.ok(!levelled(name), name);
  for (const name of ["armlab", "armvp", "coravp", "armrad", "armsolar_scav"])
    assert.ok(levelled(name), name);
});

test("what commanders wear levels no ground", () => {
  for (const name of [
    "cor_hat_xmas_reindeer",
    "cor_leftshoulder_nationwars_eec",
    "arm_necklace_xmas_santabag",
    "armpw_wings",
  ])
    assert.ok(!levelsGround(def(name, true)), name);
});
