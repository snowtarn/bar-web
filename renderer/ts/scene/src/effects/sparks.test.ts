import assert from "node:assert/strict";
import { test } from "node:test";
import { EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { BeamInstances } from "./beams.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";
import { SPARK_FLOATS, SparkFloat, SparkInstances } from "./sparks.ts";

const EPOCH = 1;
const BORN = 100;
const LASER = 0;
const EMP_BEAM = 1;
const EMP_BOMB = 2;
const CANNON = 3;
const BLIND: ShownSight = { allyTeam: 1, sees: () => false, owns: () => false };
const OWNER: ShownSight = { ...BLIND, owns: () => true };

const weapon = (id: number, name: string, kind: number, colour = [1, 0, 0]) =>
  ({
    id,
    name,
    kind,
    colour,
    size: 1,
    thickness: 2,
    areaOfEffect: 100,
    range: 500,
  }) as WeaponDefInfo;
const WEAPONS = [
  weapon(LASER, "laser", ShotKind.Beam),
  weapon(EMP_BEAM, "spider", ShotKind.Beam, [0.7, 0.7, 1]),
  weapon(EMP_BOMB, "armstil_stiletto_bomb", ShotKind.Bomb),
  weapon(CANNON, "cannon", ShotKind.Cannon),
];

// An event at (0, 0, 0); a beam's goes to (100, 20, 0).
function eventOf(type: number, id: number): EventCopy {
  const copy = new EventCopy(1);
  const kind = (WEAPONS[id] as WeaponDefInfo).kind;
  copy.words[EventWord.frame] = BORN;
  copy.words[EventWord.epoch] = EPOCH;
  copy.words[EventWord.typeKindWeapon] = type | (kind << 8) | (id << 16);
  copy.words[EventWord.teamFlagsDuration] = 3 << 16;
  copy.floats.set([100, 20, 0], EventWord.vector);
  copy.count = 1;
  return copy;
}

// The bursts `age` frames after an event.
function bursts(event: EventCopy, { age = 1, sight = FULL_SIGHT, restart = false } = {}) {
  const beams = new BeamInstances();
  const sparks = new SparkInstances();
  for (const part of [beams, sparks]) {
    part.setWeapons(WEAPONS);
    part.takeEvents(event, EPOCH);
    if (restart) part.restart();
  }
  beams.build(BORN + age, sight);
  sparks.build(BORN + age, beams, sight);
  return Array.from({ length: sparks.count }, (_, i) => [
    ...sparks.data.subarray(i * SPARK_FLOATS, (i + 1) * SPARK_FLOATS),
  ]);
}

const beam = (id: number) => eventOf(EventType.Beam, id);
const explosion = (id: number) => eventOf(EventType.Explosion, id);

test("a beam has sparks where it hits, a paralysing one lightning", () => {
  const [hot] = bursts(beam(LASER));
  assert.deepEqual(hot?.slice(0, 3), [100, 20, 0]);
  assert.equal(hot?.[SparkFloat.lightning], 0);
  assert.equal(bursts(beam(EMP_BEAM))[0]?.[SparkFloat.lightning], 1);
});

test("an EMP explosion has bursts of lightning around it for a moment", () => {
  const lightning = bursts(explosion(EMP_BOMB));
  assert.equal(lightning.length, 4);
  for (const [x = 0, , z = 0] of lightning) assert.ok(Math.hypot(x, z) <= 68);
  assert.deepEqual(bursts(explosion(EMP_BOMB), { age: 7 }), []);
});

test("the bursts of a paused game stay as they are", () => {
  assert.deepEqual(bursts(explosion(EMP_BOMB)), bursts(explosion(EMP_BOMB)));
});

test("other explosions have none", () => {
  assert.deepEqual(bursts(explosion(CANNON)), []);
});

test("an explosion out of sight has none, but the team's own has", () => {
  assert.deepEqual(bursts(explosion(EMP_BOMB), { sight: BLIND }), []);
  assert.equal(bursts(explosion(EMP_BOMB), { sight: OWNER }).length, 4);
});

test("none is left after time did not follow on", () => {
  assert.deepEqual(bursts(explosion(EMP_BOMB), { restart: true }), []);
});

test("a beam's sparks stay the same when a beam before it ends", () => {
  const seedsWith = (others: number) => {
    const beams = new BeamInstances();
    const sparks = new SparkInstances();
    for (const part of [beams, sparks]) part.setWeapons(WEAPONS);
    for (let unit = 0; unit <= others; unit++) {
      const event = beam(LASER);
      event.words[EventWord.unitId] = others - unit;
      beams.takeEvents(event, EPOCH);
    }
    beams.build(BORN + 1, FULL_SIGHT);
    sparks.build(BORN + 1, beams, FULL_SIGHT);
    return sparks.data[others * SPARK_FLOATS + SparkFloat.seed];
  };
  assert.equal(seedsWith(1), seedsWith(0));
});
