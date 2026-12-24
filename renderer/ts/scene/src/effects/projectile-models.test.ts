import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { INSTANCE_FLOATS, UNCUT } from "../units/unit-batches.ts";
import { MISSILE_FORWARD, ProjectileModels, type Sight } from "./projectile-models.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, ProjectileInstances } from "./shot-instances.ts";

const KEY_BASE = 100;
const REST_BASE = 40;
const EVERYWHERE: Sight = () => true;

function weapon(id: number, kind: number, model: string): WeaponDefInfo {
  return {
    id,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind,
    colour: [1, 1, 1],
    size: 2,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name: `weapon${id}`,
    model,
  };
}

// Weapon 0: a cannon without a model; 1 a missile and 2 a torpedo sharing one
// model; 3 a bomb with its own.
const WEAPONS = [
  weapon(0, ShotKind.Cannon, ""),
  weapon(1, ShotKind.Missile, "cormissile.s3o"),
  weapon(2, ShotKind.Torpedo, "CorMissile.s3o"),
  weapon(3, ShotKind.Bomb, "bomb.s3o"),
];

interface Shot {
  weapon: number;
  z: number; // the camera looks from the origin along -z
  team?: number;
  born?: number;
}

// Projectile instances with `shots` in slots 0.., keyframed at frame 0, flying along +x.
function instances(shots: Shot[]): ProjectileInstances {
  const out = new ProjectileInstances(8);
  shots.forEach((s, slot) => {
    const at = slot * PROJECTILE_FLOATS;
    out.data.set([0, 0, s.z], at + ProjectileFloat.position);
    out.data.set([2, 0, 0], at + ProjectileFloat.velocity);
    out.data[at + ProjectileFloat.born] = s.born ?? 0;
    out.words[at + ProjectileFloat.kindWeapon] = (WEAPONS[s.weapon]?.kind ?? 1) | (s.weapon << 16);
    out.team[slot] = s.team ?? 0;
  });
  out.slots = shots.length;
  return out;
}

// 90 degrees: a radius-1 model at distance d is 200 / d pixels across.
function view() {
  const projection = perspective(mat4(), Math.PI / 2, 1, 1, 10000);
  const camera = lookAt(
    mat4(),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 0, -1),
    Float32Array.of(0, 1, 0),
  );
  return {
    viewProjection: multiply(mat4(), projection, camera),
    pixelsPerUnit: 100,
    markerPixels: 10,
  };
}

// Both models loaded, radius 1, the mesh within `extent` of the origin.
function models(extent = 1): ProjectileModels {
  const m = new ProjectileModels(8, KEY_BASE);
  m.setWeapons(WEAPONS);
  m.modelLoaded(KEY_BASE, 1, extent);
  m.modelLoaded(KEY_BASE + 1, 1, extent);
  return m;
}

function build(m: ProjectileModels, shots: Shot[], t = 1, sight = EVERYWHERE): ProjectileModels {
  m.build(instances(shots), t, view(), sight, { restBaseOf: () => REST_BASE });
  return m;
}

const ranges = (m: ProjectileModels) => Array.from(m.ranges.subarray(0, m.rangeCount * 3));
const instance = (m: ProjectileModels, i: number) =>
  Array.from(m.models.subarray(i * INSTANCE_FLOATS, (i + 1) * INSTANCE_FLOATS));

test("a unit's shot models are those of the weapons named after it, each once", () => {
  const models = new ProjectileModels(8, KEY_BASE);
  const names = ["corstorm_rocket", "corstorm_missile", "corstormy_bomb"];
  const defs = names.map((name, id) => ({ ...weapon(id, ShotKind.Missile, "a.s3o"), name }));
  defs[2] = { ...(defs[2] as WeaponDefInfo), model: "b.s3o" };
  models.setWeapons(defs);
  assert.deepEqual(models.weapons.modelsOf("corstorm"), [0]);
});

test("the weapon table read again keeps the models loaded, a weapon more or not", () => {
  const m = models();
  const added = weapon(0, ShotKind.Missile, "rocket.s3o");
  m.setWeapons([added, ...WEAPONS.slice(1), weapon(4, ShotKind.Cannon, "")]);
  assert.deepEqual(m.weapons.names, ["cormissile.s3o", "bomb.s3o", "rocket.s3o"]);
  build(m, [{ weapon: 3, z: -10 }]);
  assert.deepEqual(ranges(m), [KEY_BASE + 1, 0, 1]);
});

test("weapons that name the same model (any case) share it; a weapon without one has none", () => {
  const m = models();
  assert.deepEqual(m.weapons.names, ["cormissile.s3o", "bomb.s3o"]);
  assert.deepEqual(Array.from(m.weapons.modelOf), [-1, 0, 0, 1]);
});

test("projectiles are instances grouped by model, keyed after the key base", () => {
  const m = build(models(), [
    { weapon: 3, z: -50 },
    { weapon: 1, z: -50 },
    { weapon: 0, z: -50 },
    { weapon: 2, z: -50 },
  ]);
  assert.deepEqual(ranges(m), [KEY_BASE, 0, 2, KEY_BASE + 1, 2, 1]);
  assert.equal(m.modelCount, 3);
});

test("an instance is placed at the drawn time, in its team, in the rest pose, whole and built", () => {
  const m = build(models(), [{ weapon: 3, z: -50, team: 5 }], 2);
  const [x, y, z, team] = instance(m, 0);
  assert.deepEqual([x, y, z, team], [4, 0, -50, 5]);
  assert.deepEqual(instance(m, 0).slice(8), [1, UNCUT, REST_BASE, -1]);
});

test("a missile's model is moved forward along its motion by 0.9 of its radius", () => {
  const m = build(models(), [{ weapon: 1, z: -50 }], 2);
  assert.ok(Math.abs((instance(m, 0)[0] as number) - (4 + MISSILE_FORWARD)) < 1e-6);
});

test("nothing is drawn before the projectile was made, or with the shots off", () => {
  assert.equal(build(models(), [{ weapon: 3, z: -50, born: 5 }], 2).modelCount, 0);
  assert.equal(build(models(), [{ weapon: 3, z: -50 }], Number.NEGATIVE_INFINITY).modelCount, 0);
});

test("a model not loaded yet, out of view, out of sight or too small is not drawn", () => {
  const unloaded = new ProjectileModels(8, KEY_BASE);
  unloaded.setWeapons(WEAPONS);
  assert.equal(build(unloaded, [{ weapon: 1, z: -50 }]).modelCount, 0);
  assert.equal(build(models(), [{ weapon: 1, z: 50 }]).modelCount, 0); // behind the camera
  assert.equal(build(models(), [{ weapon: 1, z: -50 }], 1, () => false).modelCount, 0);
  assert.equal(build(models(), [{ weapon: 1, z: -150 }]).modelCount, 0); // 1.3 pixels across
  const low = models();
  low.minPixels = 6;
  assert.equal(build(low, [{ weapon: 1, z: -50 }]).modelCount, 0); // 4 pixels across
});

test("a model's size on screen is its mesh's, not the file's radius", () => {
  assert.equal(build(models(1), [{ weapon: 1, z: -150 }]).modelCount, 0); // 1.3 pixels across
  assert.equal(build(models(3), [{ weapon: 1, z: -150 }]).modelCount, 1); // 4 pixels across
});

test("the forward offset stays the file's radius whatever the mesh's extent", () => {
  const m = build(models(3), [{ weapon: 1, z: -50 }], 2);
  assert.ok(Math.abs((instance(m, 0)[0] as number) - (4 + MISSILE_FORWARD)) < 1e-6);
});
