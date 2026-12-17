import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { BLAST_LOOKS, BlastLookIndex, blastLook, UNDER_WATER } from "./blast-looks.ts";

function weapon(kind: number, nuclear = false, harmless = false): WeaponDefInfo {
  return {
    id: 1,
    present: true,
    harmless,
    nuclear,
    kind,
    colour: [1, 1, 1],
    size: 2,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name: "w",
    model: "",
  };
}

const deathExplosion = weapon(ShotKind.Cannon);
const nuke = weapon(ShotKind.Starburst, true);

test("a nuclear missile's explosion is the nuke", () => {
  assert.equal(blastLook(nuke, 640, 50), BlastLookIndex.nuke);
});

test("death explosions are looked up by their radius", () => {
  assert.equal(blastLook(deathExplosion, 640, 50), BlastLookIndex.afus);
  assert.equal(blastLook(deathExplosion, 350, 50), BlastLookIndex.commander);
  assert.equal(blastLook(deathExplosion, 240, 50), BlastLookIndex.fusion);
});

test("small explosions keep the plain flash", () => {
  assert.equal(blastLook(deathExplosion, 120, 50), -1);
});

test("starburst rockets that are not nuclear keep the plain flash", () => {
  assert.equal(blastLook(weapon(ShotKind.Starburst), 700, 50), -1);
});

test("missiles and harmless weapons keep the plain flash", () => {
  assert.equal(blastLook(weapon(ShotKind.Missile), 213, 50), -1);
  assert.equal(blastLook(weapon(ShotKind.Cannon, false, true), 640, 50), -1);
});

test("explosions under water and of unknown weapons keep the plain flash", () => {
  assert.equal(blastLook(deathExplosion, 640, UNDER_WATER - 1), -1);
  assert.equal(blastLook(undefined, 640, 50), -1);
});

test("every look lasts as long as its longest-lived particle", () => {
  for (const look of BLAST_LOOKS) assert.ok(look.span >= 60, look.name);
});
