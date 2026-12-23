import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { lightLook, NO_LIGHTS } from "./light-looks.ts";

function look(weapon: Partial<WeaponDefInfo>) {
  return lightLook({
    id: 0,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind: ShotKind.Cannon,
    colour: [1, 0.8, 0.4],
    size: 0,
    thickness: 0,
    areaOfEffect: 48,
    range: 600,
    name: "armstump_gun",
    model: "",
    ...weapon,
  });
}

const near = (value: number | undefined, expected: number) =>
  assert.ok(Math.abs((value ?? 0) - expected) < expected * 0.02, `${value}, not ${expected}`);

test("a weapon that harms nothing gives no light", () => {
  assert.equal(look({ harmless: true }), NO_LIGHTS);
});

test("a shell lights its muzzle, its way and where it explodes", () => {
  const { shot, muzzle, blast, beam } = look({});
  assert.ok(shot && muzzle && blast);
  assert.equal(beam, null);
  assert.ok(blast.radius > shot.radius);
});

test("a missile's damage is read from its size, as the engine made it: BAR's widget has these numbers", () => {
  const { shot } = look({ kind: ShotKind.Missile, size: 2 + 800 / 400, areaOfEffect: 100 });
  const reach = 100 * 2.2025;
  const strength = 800 / 1600 + reach / 2800;
  near(shot?.radius, (strength * 75 + reach * 2.4) * 0.33);
  near(shot?.colour[0], 0.8 * strength * 0.33);
});

test("a dying unit's explosion is brighter than a shell's of the same area", () => {
  const brightness = (name: string) => look({ name }).blast?.colour[0] as number;
  assert.ok(brightness("largeexplosiongeneric") > 1.5 * brightness("armstump_gun"));
});

test("a paralysing explosion shines blue", () => {
  const [red = 0, , blue = 0] = look({ name: "empblast" }).blast?.colour ?? [];
  assert.ok(blue > 1.5 * red);
});

test("a nuclear missile's explosion burns for seconds", () => {
  const { blast } = look({ kind: ShotKind.Starburst, nuclear: true });
  assert.ok((blast?.life as number) > 100);
  assert.ok((blast?.radius as number) > 1000);
});

test("a laser's beam is lit along its way and where it hits", () => {
  const { beam, blast } = look({ kind: ShotKind.Beam, size: 2.2, colour: [1, 0, 0] });
  assert.equal(blast, null); // its hits come with the beam
  assert.ok(beam && beam.hit.radius > 0);
  assert.ok((beam.colour[0] as number) > (beam.colour[1] as number));
});

test("a weapon without a colour burns as fire", () => {
  const { blast } = look({ kind: ShotKind.Flame, colour: [0, 0, 0] });
  const [r, g, b] = blast?.colour ?? [0, 0, 0];
  assert.ok(r > g && g > b && b > 0);
});
