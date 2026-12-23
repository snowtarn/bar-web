import assert from "node:assert/strict";
import { test } from "node:test";
import { ExplosionEventFlags, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import {
  BLAST_LOOKS,
  BlastLookIndex,
  blastLook,
  blastScale,
  seenByAll,
  UNDER_WATER,
} from "./blast-looks.ts";

function weapon(kind: number, nuclear = false, harmless = false): WeaponDefInfo {
  return {
    id: 1,
    present: true,
    harmless,
    nuclear,
    paralyser: false,
    damage: 0,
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

/** Whether no colour of the look at `index` is redder than it is blue. */
const isCool = (index: number): boolean =>
  (BLAST_LOOKS[index]?.systems ?? []).every(({ colours }) =>
    colours.every((red, i) => i % 4 !== 0 || red <= (colours[i + 2] as number)),
  );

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

test("paralysing explosions of any size are blue, and larger ones have more", () => {
  const emp = { ...weapon(ShotKind.Starburst), name: "armthor_emp_missile" };
  assert.equal(blastLook(emp, 60, 50), BlastLookIndex.smallEmp);
  assert.equal(blastLook(emp, 100, 50), BlastLookIndex.largeEmp);
  assert.equal(blastLook({ ...emp, kind: ShotKind.Missile }, 156, 50), BlastLookIndex.hugeEmp);
});

test("a paralysing beam has no blast", () => {
  assert.equal(blastLook({ ...weapon(ShotKind.Beam), name: "armthor_emp" }, 4, 50), -1);
});

test("every particle of a paralysing blast is bluer than it is red", () => {
  const { smallEmp, largeEmp, hugeEmp } = BlastLookIndex;
  for (const index of [smallEmp, largeEmp, hugeEmp]) assert.ok(isCool(index));
});

test("explosions under water are froth, those of buildings the large one", () => {
  const { smallUnderwater, largeUnderwater } = BlastLookIndex;
  assert.equal(blastLook(weapon(ShotKind.Torpedo), 16, UNDER_WATER - 1), smallUnderwater);
  assert.equal(blastLook(deathExplosion, 170, UNDER_WATER - 1), largeUnderwater);
  assert.equal(blastLook(weapon(ShotKind.Beam), 16, UNDER_WATER - 1), -1);
});

test("a torpedo is under water up to the surface, a shell is not", () => {
  assert.equal(blastLook(weapon(ShotKind.Torpedo), 16, -1), BlastLookIndex.smallUnderwater);
  assert.equal(blastLook(weapon(ShotKind.Torpedo), 16, 1), -1);
  assert.equal(blastLook(deathExplosion, 16, -1), -1);
});

test("nothing under water is warm", () => {
  const { smallUnderwater, largeUnderwater } = BlastLookIndex;
  for (const index of [smallUnderwater, largeUnderwater]) assert.ok(isCool(index));
});

test("four times the damage radius is a blast twice as large under water", () => {
  assert.equal(blastScale(BlastLookIndex.smallUnderwater, 64), 2);
  assert.equal(blastScale(BlastLookIndex.fusion, 480), 2);
});

test("explosions of unknown weapons keep the plain flash", () => {
  assert.equal(blastLook(undefined, 640, 50), -1);
});

test("every look lasts as long as its longest-lived particle", () => {
  for (const look of BLAST_LOOKS)
    assert.ok(
      look.systems.every((s) => s.life + (s.lifeSpread ?? 0) <= look.span),
      look.name,
    );
});

test("nuclear, reactor and commander blasts are for all to see, other explosions are not", () => {
  const named = (name: string) => ({ ...deathExplosion, name });
  assert.ok(seenByAll(weapon(ShotKind.Starburst, true), 0));
  assert.ok(seenByAll(named("commanderexplosion"), 0));
  assert.ok(seenByAll(named("fusionexplosion"), 0));
  assert.ok(!seenByAll(named("largebuildingexplosiongeneric"), 0));
});

test("where the weapons' damage is known, the explosion itself says who sees it", () => {
  const known = { ...deathExplosion, name: "commanderexplosion", damage: 5000 };
  assert.ok(!seenByAll(known, 0));
  assert.ok(seenByAll({ ...known, name: "unheard_of" }, ExplosionEventFlags.SeenByAll));
});
