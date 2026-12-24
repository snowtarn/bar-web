import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { Trail, weaponLook } from "./weapon-looks.ts";

function weapon(kind: number, size: number, nuclear = false): WeaponDefInfo {
  return {
    id: 0,
    present: true,
    harmless: false,
    nuclear,
    paralyser: false,
    damage: 0,
    kind,
    colour: [1, 0.5, 0],
    size,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name: "w",
    model: "",
  };
}

test("shells, lasers and beams leave nothing", () => {
  for (const kind of [ShotKind.Cannon, ShotKind.Laser, ShotKind.Beam])
    assert.equal(weaponLook(weapon(kind, 3)).trail, Trail.none);
});

test("torpedoes leave bubbles and have no flame", () => {
  const look = weaponLook(weapon(ShotKind.Torpedo, 3));
  assert.equal(look.trail, Trail.bubbles);
  assert.equal(look.flameLength, 0);
});

test("a flame thrower's fire reaches as far as its weapon, and leaves no trail", () => {
  const look = weaponLook(weapon(ShotKind.Flame, 2));
  assert.equal(look.flameLength, 600);
  assert.equal(look.trail, Trail.none);
});

test("an anti-air missile has BAR's long thin flame and a short light trail", () => {
  const look = weaponLook(weapon(ShotKind.Missile, 2));
  assert.equal(look.trail, Trail.smoke);
  assert.equal(look.flameLength, 32);
  assert.equal(look.smokeTime, 12);
  assert.ok(look.smokeTone > 0.5);
});

test("a rocket bot's flame begins behind its rocket, an anti-air missile's inside it", () => {
  const rocket = weaponLook(weapon(ShotKind.Missile, 2.3925));
  assert.deepEqual([rocket.flameLength, rocket.flameBack, rocket.smokeTime], [20, 3, 28]);
  assert.equal(weaponLook(weapon(ShotKind.Missile, 2)).flameBack, -8);
});

test("a small rocket's flame is about BAR's tiny one", () => {
  assert.ok(weaponLook(weapon(ShotKind.Missile, 2.16)).flameLength < 20);
});

test("a rocket's smoke is dark", () => {
  assert.ok(weaponLook(weapon(ShotKind.Missile, 2.8)).smokeTone < 0.5);
});

test("a nuclear missile has BAR's nuke flame and the longest trail", () => {
  const look = weaponLook(weapon(ShotKind.Starburst, 33.25, true));
  assert.equal(look.flameLength, 105);
  assert.equal(look.flameWidth, 7);
  assert.equal(look.smokeTime, 130);
});

test("a tactical nuke's flame is at least BAR's 72 elmos", () => {
  assert.equal(weaponLook(weapon(ShotKind.Starburst, 12, true)).flameLength, 72);
});

test("a medium starburst rocket's flame is about BAR's 24 elmos", () => {
  const look = weaponLook(weapon(ShotKind.Starburst, 4.12));
  assert.ok(Math.abs(look.flameLength - 24) < 1);
});

const shellLook = (def: Partial<WeaponDefInfo>) =>
  weaponLook({ ...weapon(ShotKind.Cannon, 0), ...def });

test("a shell is as wide as BAR draws it, by its damage radius and range", () => {
  const pawn = shellLook({ areaOfEffect: 4, range: 180 }).flameWidth;
  const artillery = shellLook({ areaOfEffect: 80, range: 2450 }).flameWidth;
  assert.ok(Math.abs(pawn - 2.1) < 0.1);
  assert.ok(Math.abs(artillery - 6.5) < 0.1);
});

test("a shell drawn as a model has no width of its own", () => {
  assert.equal(shellLook({ model: "bomb.s3o" }).flameWidth, 0);
});

test("a cannon that damages nothing has no shell", () => {
  assert.equal(shellLook({ harmless: true, areaOfEffect: 24, range: 800 }).flameWidth, 0);
});

test("artillery has a trail, wider the further it fires", () => {
  const bigBertha = shellLook({ areaOfEffect: 67.5, range: 4650 });
  const mortar = shellLook({ areaOfEffect: 60, range: 820 });
  assert.ok(mortar.flameLength > 0);
  assert.ok(bigBertha.glowSize > 4 * mortar.glowSize);
});

test("tanks, a Shiva and a commander's cannon have no trail", () => {
  const cannons = [
    { areaOfEffect: 24, range: 350 },
    { areaOfEffect: 80, range: 650 },
    { areaOfEffect: 146, range: 750 },
  ];
  for (const cannon of cannons) assert.equal(shellLook(cannon).flameLength, 0);
});
