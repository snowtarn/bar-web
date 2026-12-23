import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { empLook, isParalyser } from "./spark-looks.ts";

const PALE: [number, number, number] = [0.7, 0.7, 1];
const RED: [number, number, number] = [1, 0, 0];

const weapon = (name: string, kind: number, colour = RED, areaOfEffect = 100) =>
  ({ name, kind, colour, areaOfEffect }) as WeaponDefInfo;

test("a weapon paralyses by its name, a beam by its pale blue as well", () => {
  assert.ok(isParalyser(weapon("armemp_armemp_weapon", ShotKind.Missile)));
  assert.ok(isParalyser(weapon("armstil_stiletto_bomb", ShotKind.Bomb)));
  assert.ok(isParalyser(weapon("armspid_spider", ShotKind.Beam, PALE)));
  assert.ok(!isParalyser(weapon("armllt_arm_lightlaser", ShotKind.Beam)));
  assert.ok(!isParalyser(weapon("armstump_cannon", ShotKind.Cannon, PALE)));
});

test("a weapon whose damage is known paralyses if it says so, whatever its name", () => {
  const known = (name: string, paralyser: boolean) => ({
    ...weapon(name, ShotKind.Cannon),
    paralyser,
    damage: 900,
  });
  assert.ok(isParalyser(known("unheard_of", true)));
  assert.ok(!isParalyser(known("empblast", false)));
});

test("a larger EMP explosion has more and longer lightning", () => {
  const small = empLook(weapon("armthor_emp", ShotKind.Beam, PALE, 5.5));
  const large = empLook(weapon("empblast", ShotKind.Cannon, RED, 200));
  assert.deepEqual([small?.bursts, large?.bursts], [1, 4]);
  assert.ok((small?.reach as number) < (large?.reach as number));
});

test("another weapon has none", () => {
  assert.equal(empLook(weapon("armstump_cannon", ShotKind.Cannon)), null);
});
