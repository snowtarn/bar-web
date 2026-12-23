import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { ordinaryLook } from "./ordinary-blasts.ts";

const weapon = (def: Partial<WeaponDefInfo> = {}) =>
  ({ present: true, harmless: false, kind: ShotKind.Cannon, ...def }) as WeaponDefInfo;

test("a shell's explosion is an ordinary one, a bullet's a small hit", () => {
  assert.equal(ordinaryLook(weapon(), 60), 0);
  assert.equal(ordinaryLook(weapon(), 12), 1);
});

test("a flame has fire only, whatever its radius", () => {
  assert.equal(ordinaryLook(weapon({ kind: ShotKind.Flame }), 60), 2);
});

test("a harmless weapon and one that is not known have none", () => {
  assert.equal(ordinaryLook(weapon({ harmless: true }), 60), -1);
  assert.equal(ordinaryLook(undefined, 60), -1);
});
