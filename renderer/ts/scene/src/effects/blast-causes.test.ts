import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { blastCause } from "./blast-causes.ts";

const weapon = (def: Partial<WeaponDefInfo> = {}) =>
  ({
    present: true,
    harmless: false,
    kind: ShotKind.Cannon,
    range: 600,
    name: "w",
    ...def,
  }) as WeaponDefInfo;

test("a cannon's explosion is a shell's, a bullet's or a large one by its radius", () => {
  assert.equal(blastCause(weapon(), 60), "shell");
  assert.equal(blastCause(weapon(), 12), "bullet");
  assert.equal(blastCause(weapon(), 150), "large");
});

test("an explosion that nothing fires is a death", () => {
  const death = weapon({ range: 10, name: "smallexplosiongeneric" });
  assert.equal(blastCause(death, 18), "smallDeath");
  assert.equal(blastCause(death, 48), "death");
  assert.equal(blastCause(death, 170), "largeDeath");
});

test("a raptor's death has a range, and is one by its name", () => {
  assert.equal(blastCause(weapon({ range: 450, name: "bigbug_death" }), 19), "smallDeath");
});

test("a burning tree is no death", () => {
  assert.equal(blastCause(weapon({ range: 10, name: "treefire_small" }), 10), "treeFire");
});

test("beams, missiles and flames are told by their kind", () => {
  assert.equal(blastCause(weapon({ kind: ShotKind.Beam }), 6), "beam");
  assert.equal(blastCause(weapon({ kind: ShotKind.Missile }), 48), "missile");
  assert.equal(blastCause(weapon({ kind: ShotKind.Missile }), 8), "smallMissile");
  assert.equal(blastCause(weapon({ kind: ShotKind.Flame }), 60), "flame");
});

test("a harmless weapon and one that is not known show nothing", () => {
  assert.equal(blastCause(weapon({ harmless: true }), 60), null);
  assert.equal(blastCause(undefined, 60), null);
});
