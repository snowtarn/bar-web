import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { beamLook } from "./beam-looks.ts";

const RED: [number, number, number] = [1, 0, 0];
const DARK: [number, number, number] = [0.2, 0.2, 0.6];
const PALE: [number, number, number] = [0.7, 0.7, 1];

function look(weapon: Partial<WeaponDefInfo>) {
  return beamLook({
    id: 0,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind: ShotKind.Beam,
    colour: RED,
    size: 2,
    thickness: 0.001, // as BAR sets it
    areaOfEffect: 5.5,
    range: 430,
    name: "beam",
    model: "",
    ...weapon,
  });
}

test("a thickness the game gives is used as it is", () => {
  assert.ok(Math.abs(look({ thickness: 4 }).width - 1.2) < 1e-9);
});

test("a hidden beam's width follows its range: BAR's light laser tower is 0.76 elmos", () => {
  const tower = look({ range: 430 }).width;
  assert.ok(Math.abs(tower - 0.76) < 0.05, `${tower}`);
  assert.ok(look({ range: 140 }).width < tower);
  assert.ok(look({ range: 1400 }).width > 2 * tower);
});

test("a hidden dark beam is thick, a pale one thin", () => {
  const red = look({}).width;
  assert.ok(look({ colour: DARK }).width > red);
  assert.ok(look({ colour: PALE, range: 280 }).width < red);
});

test("thicker beams have larger flares and fade for longer, 3 to 8 frames", () => {
  const [thin, thick] = [look({ thickness: 1 }), look({ thickness: 6 })];
  assert.ok(thick.flare > thin.flare);
  assert.deepEqual([thin.fade, thick.fade], [3, 8]);
});

test("a hit glows as wide as the beam's area of damage, and not at all if it does none", () => {
  assert.equal(look({ areaOfEffect: 80 }).hit, 40);
  assert.equal(look({ harmless: true }).hit, 0);
});
