import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { emitsAt, LAUNCH_LOOKS, launchLook } from "./launch-looks.ts";

function weapon(kind: number, size: number, nuclear: boolean): WeaponDefInfo {
  return {
    id: 1,
    present: true,
    harmless: false,
    nuclear,
    paralyser: false,
    damage: 0,
    kind,
    colour: [1, 1, 1],
    size,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name: "w",
    model: "",
  };
}

test("a nuclear missile has the huge liftoff, a tactical one the large", () => {
  assert.equal(
    LAUNCH_LOOKS[launchLook(weapon(ShotKind.Starburst, 33.25, true))]?.name,
    "nuclear missile",
  );
  assert.equal(
    LAUNCH_LOOKS[launchLook(weapon(ShotKind.Starburst, 12, true))]?.name,
    "tactical nuclear missile",
  );
});

test("other rockets have no launch cloud here", () => {
  assert.equal(launchLook(weapon(ShotKind.Starburst, 7, false)), -1);
  assert.equal(launchLook(weapon(ShotKind.Missile, 33, true)), -1);
  assert.equal(launchLook(undefined), -1);
});

test("the ground cloud is emitted every frame while low, every other frame a little higher", () => {
  const dust = { systems: [], every: 120, odd: 180 };
  assert.ok(emitsAt(dust, 100, 4));
  assert.ok(emitsAt(dust, 150, 5));
  assert.ok(!emitsAt(dust, 150, 4));
  assert.ok(!emitsAt(dust, 200, 5));
});
