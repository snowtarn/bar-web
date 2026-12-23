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

test("an anti-air missile has BAR's long thin flame and a short light trail", () => {
  const look = weaponLook(weapon(ShotKind.Missile, 2));
  assert.equal(look.trail, Trail.smoke);
  assert.equal(look.flameLength, 32);
  assert.equal(look.smokeTime, 12);
  assert.ok(look.smokeTone > 0.5);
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
