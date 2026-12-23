import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { type Blast, craterLife, craterOf, craterRule } from "./crater-looks.ts";

function weapon(kind: number, name: string, areaOfEffect = 50): WeaponDefInfo {
  return {
    id: 0,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind,
    colour: [1, 1, 1],
    size: 1,
    thickness: 1,
    areaOfEffect,
    range: 600,
    name,
    model: "",
  };
}

const ON_GROUND: Blast = { x: 100, y: 10, z: 200, ground: 10, frame: 300 };

test("a plain weapon's decal is 1.4 times its damage radius, one of three cracks", () => {
  const rule = craterRule(weapon(ShotKind.Laser, "armllt_laser"), false);
  assert.equal(rule.radius, 70);
  assert.deepEqual(rule.textures, [
    "t_groundcrack_17_a",
    "t_groundcrack_21_a",
    "t_groundcrack_10_a",
  ]);
});

test("a decal larger than 500 elmos is the large crack, a Juno's 700 elmos whatever its radius", () => {
  assert.deepEqual(craterRule(weapon(ShotKind.Cannon, "big", 400), false).textures, [
    "t_groundcrack_21_a",
  ]);
  assert.equal(craterRule(weapon(ShotKind.Starburst, "armjuno_weapon", 10), false).radius, 700);
});

test("a dgun's decal is two and a half times the plain one", () => {
  assert.equal(craterRule(weapon(ShotKind.Fireball, "armcom_disintegrator"), false).radius, 175);
});

test("a paralysing weapon's decal is cold", () => {
  assert.equal(craterRule(weapon(ShotKind.Starburst, "armemp_weapon"), false).heatStart, 0);
  assert.equal(craterRule(weapon(ShotKind.Bomb, "armstil_stiletto_bomb"), false).heatStart, 100);
});

test("an explosion as high above the ground as the decal's radius leaves none", () => {
  const rule = craterRule(weapon(ShotKind.Laser, "l"), false);
  assert.equal(craterOf(rule, { ...ON_GROUND, y: 10 + 200 }), null);
  assert.notEqual(craterOf(rule, ON_GROUND), null);
});

test("the same explosion makes the same decal", () => {
  const rule = craterRule(weapon(ShotKind.Laser, "l"), false);
  assert.deepEqual(craterOf(rule, ON_GROUND), craterOf(rule, ON_GROUND));
});

test("a decal on the ground is at the explosion, made then, within the radius's variation", () => {
  const c = craterOf(craterRule(weapon(ShotKind.Laser, "l"), false), ON_GROUND);
  assert.ok(c);
  assert.deepEqual([c.x, c.z, c.born], [100, 200, 300]);
  assert.ok(c.radius >= 70 * 0.85 && c.radius <= 70 * 1.15);
});

test("a decal lasts until its alpha has decayed", () => {
  const c = craterOf(craterRule(weapon(ShotKind.Laser, "l"), false), ON_GROUND);
  assert.ok(c);
  assert.equal(craterLife(c), c.alphaStart / c.alphaDecay);
});
