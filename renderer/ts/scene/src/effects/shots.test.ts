// The shots' CPU side: the effect ring's runs, the weapon table, live positions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { WEAPON_FLOATS, weaponData } from "../frame/tables.ts";
import {
  EventType,
  PROJECTILE_RECORD_WORDS,
  ProjectileWord,
  ShotKind,
  WeaponDef,
} from "../reader/layout.ts";
import { parseWeaponDefs } from "../reader/records.ts";
import { livePositions, ProjectileCopy } from "../reader/shot-copies.ts";
import { ringRuns } from "./shot-instances.ts";
import { weaponLook } from "./weapon-looks.ts";

function copyWith(changed: number[], live: number[], slotsInUse: number): ProjectileCopy {
  const copy = new ProjectileCopy(8);
  changed.forEach((slot, i) => {
    copy.changed[i] = slot;
  });
  copy.changedCount = changed.length;
  for (const slot of live) copy.words[slot * PROJECTILE_RECORD_WORDS + ProjectileWord.flags] = 1;
  copy.slotsInUse = slotsInUse;
  return copy;
}

const runsOf = (written: number, count: number, capacity: number) => {
  const out = new Int32Array(6);
  const n = ringRuns(written, count, capacity, out);
  return [...out.subarray(0, n * 3)];
};

test("events go after the ones on the GPU, wrapping around its ring", () => {
  assert.deepEqual(runsOf(0, 3, 8), [0, 0, 3]);
  assert.deepEqual(runsOf(6, 4, 8), [0, 6, 2, 2, 0, 2]);
});

test("a read with more events than the ring keeps the latest", () => {
  assert.deepEqual(runsOf(0, 10, 8), [2, 2, 6, 8, 0, 2]);
});

test("weapon data holds colour and size, then thickness, radius, kind and harmless, by id", () => {
  const data = weaponData([
    {
      id: 1,
      present: true,
      harmless: false,
      nuclear: false,
      paralyser: false,
      damage: 0,
      kind: ShotKind.Laser,
      colour: [1, 0.5, 0],
      size: 3,
      thickness: 2,
      areaOfEffect: 8,
      range: 500,
      name: "laser",
      model: "",
    },
  ]);
  assert.equal(data.length, 2 * WEAPON_FLOATS);
  const laser = data.subarray(WEAPON_FLOATS, WEAPON_FLOATS + 8);
  assert.deepEqual([...laser], [1, 0.5, 0, 3, 2, 8, ShotKind.Laser, 0]);
});

test("a harmless weapon (a walker's footstep) is marked so that its events draw no effect", () => {
  const footstep = {
    id: 0,
    present: true,
    harmless: true,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind: ShotKind.Cannon,
    colour: [1, 1, 1] as [number, number, number],
    size: 2.5,
    thickness: 1,
    areaOfEffect: 64,
    range: 0,
    name: "armbanth_banthfootstep",
    model: "",
  };
  assert.equal(weaponData([footstep])[7], 1);
  assert.equal(weaponData([{ ...footstep, harmless: false }])[7], 0);
  assert.equal(weaponData([{ ...footstep, harmless: false, name: "treefire_large" }])[7], 1);
});

test("a live projectile is where its keyframe's motion rule puts it", () => {
  const copy = copyWith([], [1], 2);
  const at = PROJECTILE_RECORD_WORDS + ProjectileWord.frame;
  copy.words[at] = 100;
  copy.floats.set(
    [10, 50, 0, 2, 1, 0, 0, -0.5, 0],
    PROJECTILE_RECORD_WORDS + ProjectileWord.position,
  );
  // k = 4: 10 + 4 * 2, 50 + 4 * 1 - 0.5 * 10
  assert.deepEqual(livePositions(copy, 104), [[18, 49, 0]]);
});

test("live positions can be kept to some weapons", () => {
  const copy = copyWith([], [1], 2);
  const w = PROJECTILE_RECORD_WORDS;
  copy.words[w + ProjectileWord.kindTeamWeapon] = (7 << 16) >>> 0;
  assert.equal(livePositions(copy, 0, (weapon) => weapon === 7).length, 1);
  assert.equal(livePositions(copy, 0, (weapon) => weapon === 8).length, 0);
});

// Engine data (tests/fixtures/render-interface/engine-footstep.json): a walking
// Titan's footstep, its weapon definition record as the exporter writes it and
// one of its Explosion events from the 8v8. Drawn as an explosion, it would be a
// fireball growing to its 64-elmo radius every step.
test("a Titan's footstep, as the engine exported it, draws no effect", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL(
        "../../../../../tests/fixtures/render-interface/engine-footstep.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const count = fixture.weaponId + 1;
  const { bytes } = WeaponDef;
  const table = new Uint8Array(16 + count * bytes);
  new Uint32Array(table.buffer, 0, 4).set([0, count, bytes, 16]);
  table.set(Buffer.from(fixture.record, "hex"), 16 + fixture.weaponId * bytes);
  const defs = parseWeaponDefs(table);
  const footstep = defs[fixture.weaponId];
  assert.equal(footstep?.name, "armbanth_banthfootstep");
  assert.equal(footstep?.harmless, true);
  const [type, weapon] = [fixture.event[1] & 0xff, fixture.event[1] >>> 16];
  assert.deepEqual([type, weapon], [EventType.Explosion, fixture.weaponId]);
  assert.equal(weaponData(defs)[weapon * WEAPON_FLOATS + 7], 1);
});

test("weapon data holds a missile's look after its sizes", () => {
  const missile = {
    id: 0,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind: ShotKind.Missile,
    colour: [1, 0.5, 0] as [number, number, number],
    size: 2,
    thickness: 1,
    areaOfEffect: 8,
    range: 500,
    name: "aa",
    model: "",
  };
  const look = weaponLook(missile);
  const expected = [
    look.flameLength,
    look.flameWidth,
    look.glowSize,
    look.flameBack,
    look.smokeTime,
  ];
  const data = weaponData([missile]);
  assert.deepEqual([...data.subarray(8, 13)], [...Float32Array.from(expected)]);
});
