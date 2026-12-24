import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  PROJECTILE_RECORD_WORDS,
  ProjectileWord,
  ShotKind,
} from "../reader/layout.ts";
import { EventCopy, ProjectileCopy } from "../reader/shot-copies.ts";
import {
  EFFECT_FLOATS,
  EffectFloat,
  EffectInstances,
  effectCensus,
  effectLifetime,
  PROJECTILE_FLOATS,
  ProjectileFloat,
  ProjectileInstances,
} from "./shot-instances.ts";

// A projectile record in `slot`: kind, team 3, weapon, keyframe frame, made at
// `born`, live or not, position (1, 2, 3), velocity (4, 5, 6), acceleration (7, 8, 9).
function putProjectile(copy: ProjectileCopy, slot: number, kind: number, live: boolean): void {
  const at = slot * PROJECTILE_RECORD_WORDS;
  copy.words[at + ProjectileWord.frame] = 100;
  copy.words[at + ProjectileWord.createdFrame] = 90;
  copy.words[at + ProjectileWord.kindTeamWeapon] = kind | (3 << 8) | (42 << 16);
  copy.words[at + ProjectileWord.flags] = live ? 1 : 0;
  copy.floats.set([1, 2, 3, 4, 5, 6, 7, 8, 9], at + ProjectileWord.position);
}

function projectiles(changed: number[], slotsInUse: number): ProjectileCopy {
  const copy = new ProjectileCopy(8);
  copy.changed.set(changed);
  copy.changedCount = changed.length;
  copy.slotsInUse = slotsInUse;
  return copy;
}

test("a changed projectile slot is decoded into the renderer's layout", () => {
  const copy = projectiles([2], 3);
  putProjectile(copy, 2, ShotKind.Laser, true);
  const instances = new ProjectileInstances(8);
  instances.decode(copy);
  const p = instances.data.subarray(2 * PROJECTILE_FLOATS, 3 * PROJECTILE_FLOATS);
  assert.deepEqual([...p.subarray(0, 11)], [1, 2, 3, 100, 4, 5, 6, 90, 7, 8, 9]);
  const word = instances.words[2 * PROJECTILE_FLOATS + ProjectileFloat.kindWeapon];
  assert.equal(word, ShotKind.Laser | (42 << 16));
});

test("a projectile that is not live has kind 0 (not drawn)", () => {
  const copy = projectiles([0], 1);
  putProjectile(copy, 0, ShotKind.Laser, false);
  const instances = new ProjectileInstances(8);
  instances.decode(copy);
  assert.equal((instances.words[ProjectileFloat.kindWeapon] as number) & 0xffff, 0);
});

test("the changed slots are one range of instances; live ones are counted", () => {
  const copy = projectiles([5, 2, 3], 6);
  for (const slot of [2, 3, 5]) putProjectile(copy, slot, ShotKind.Cannon, slot !== 3);
  const instances = new ProjectileInstances(8);
  instances.decode(copy);
  assert.deepEqual([instances.firstChanged, instances.endChanged], [2, 6]);
  assert.equal(instances.live, 2);
  assert.equal(instances.slots, 6);
});

test("a read with no changed slot has an empty range", () => {
  const instances = new ProjectileInstances(8);
  instances.decode(projectiles([], 4));
  assert.equal(instances.endChanged, instances.firstChanged);
});

test("an event is decoded into the renderer's layout, in order", () => {
  const copy = new EventCopy(4);
  const at = EVENT_RECORD_WORDS;
  copy.words[at + EventWord.frame] = 77;
  copy.words[at + EventWord.typeKindWeapon] = EventType.Beam | (ShotKind.Laser << 8) | (9 << 16);
  copy.floats.set([1, 2, 3, 4, 5, 6], at + EventWord.position);
  copy.floats[at + EventWord.radius] = 12.5;
  copy.words[at + EventWord.teamFlagsDuration] = 2 | (1 << 8) | (30 << 16);
  copy.count = 2;
  const effects = new EffectInstances(4);
  effects.decode(copy, 0);
  assert.equal(effects.count, 2);
  const e = effects.data.subarray(EFFECT_FLOATS, 2 * EFFECT_FLOATS);
  assert.deepEqual([...e.subarray(0, 8)], [1, 2, 3, 77, 4, 5, 6, 12.5]);
  const words = effects.words.subarray(EFFECT_FLOATS + EffectFloat.type, EFFECT_FLOATS + 11);
  assert.deepEqual([...words], [EventType.Beam, ShotKind.Laser, 9]);
  assert.equal(e[EffectFloat.duration], 30);
});

test("laser beams and their hits are not effects, lightning and other hits are", () => {
  const copy = new EventCopy(4);
  const { Beam, Explosion } = EventType;
  [
    [Beam, ShotKind.Beam],
    [Explosion, ShotKind.Beam],
    [Beam, ShotKind.Lightning],
    [Explosion, ShotKind.Cannon],
  ].forEach(([type = 0, kind = 0], i) => {
    copy.words[i * EVENT_RECORD_WORDS + EventWord.typeKindWeapon] = type | (kind << 8);
  });
  copy.count = 4;
  const effects = new EffectInstances(4);
  effects.decode(copy, 0);
  const types = [0, 1, 2, 3].map((i) => effects.words[i * EFFECT_FLOATS + EffectFloat.type]);
  assert.deepEqual(types, [EventType.None, EventType.None, Beam, Explosion]);
});

// A read of explosions at `frames`, published in `epoch`.
function explosions(frames: number[], epoch = 1): EventCopy {
  const copy = new EventCopy(16);
  frames.forEach((frame, i) => {
    const at = i * EVENT_RECORD_WORDS;
    copy.words[at + EventWord.frame] = frame;
    copy.words[at + EventWord.typeKindWeapon] = EventType.Explosion;
    copy.floats[at + EventWord.position] = frame; // one place per frame
    copy.floats[at + EventWord.radius] = 24;
    copy.words[at + EventWord.epoch] = epoch;
  });
  copy.count = frames.length;
  return copy;
}

const ringFrames = (effects: EffectInstances) =>
  Array.from(
    { length: effects.drawn },
    (_, i) => effects.data[i * EFFECT_FLOATS + EffectFloat.frame] as number,
  );

test("a read's effects go into the ring after the ones there, wrapping round", () => {
  const effects = new EffectInstances(4);
  effects.decode(explosions([1, 2, 3]), 1);
  effects.decode(explosions([4, 5]), 1);
  assert.deepEqual(ringFrames(effects), [5, 2, 3, 4]);
  assert.deepEqual([...effects.runs.subarray(0, effects.runCount * 3)], [0, 3, 1, 1, 0, 1]);
});

test("only the events of the epoch drawn are taken", () => {
  const effects = new EffectInstances(8);
  const copy = explosions([10, 11, 12], 1);
  copy.words[EVENT_RECORD_WORDS + EventWord.epoch] = 2;
  effects.decode(copy, 2);
  assert.deepEqual(ringFrames(effects), [11]);
  assert.equal(effects.count, 1);
});

test("a restart empties the ring: nothing of before is drawn", () => {
  const effects = new EffectInstances(8);
  effects.decode(explosions([100, 101]), 1);
  effects.restart();
  assert.equal(effects.drawn, 0);
  effects.decode(explosions([40], 2), 2);
  assert.deepEqual(ringFrames(effects), [40]);
});

test("the census counts the effects that show at a time, and those that show twice", () => {
  const effects = new EffectInstances(8);
  effects.decode(explosions([50, 60]), 1);
  effects.decode(explosions([50]), 1);
  assert.deepEqual(effectCensus(effects, 55), { live: 2, twice: 1 });
  assert.deepEqual(effectCensus(effects, 45), { live: 0, twice: 0 });
});

test("of a burst of lightning, a bolt a frame, only the latest few show", () => {
  const life = effectLifetime(EventType.Beam, 0, 1);
  const showing = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((age) => age < life);
  assert.equal(showing.length, 4); // the oldest all but faded
});
