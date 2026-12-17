import assert from "node:assert/strict";
import { test } from "node:test";
import { EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { BLAST_LOOKS, BlastLookIndex } from "./blast-looks.ts";
import { CloudInstances } from "./clouds.ts";
import { PARTICLE_FLOATS, ParticleFloat, Shape } from "./particle-systems.ts";
import {
  EffectFloat,
  EffectInstances,
  PROJECTILE_FLOATS,
  ProjectileFloat,
  ProjectileInstances,
} from "./shot-instances.ts";

function weapon(id: number, kind: number, size: number, nuclear: boolean): WeaponDefInfo {
  return {
    id,
    present: true,
    harmless: false,
    nuclear,
    kind,
    colour: [1, 1, 1],
    size,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name: `w${id}`,
    model: "",
  };
}

// Weapon 0 a cannon (death explosions), 1 a nuclear missile.
const WEAPONS = [weapon(0, ShotKind.Cannon, 2, false), weapon(1, ShotKind.Starburst, 33, true)];
const FLAT_MAP = { heights: new Float32Array(4).fill(20), width: 2, height: 2, squareSize: 8 };

function clouds(): CloudInstances {
  const c = new CloudInstances(FLAT_MAP, 8);
  c.setWeapons(WEAPONS);
  return c;
}

// A read of one explosion of `weapon` with damage radius `radius` at frame 100, height `y`.
function explosion(weapon: number, radius: number, y = 50): EventCopy {
  const copy = new EventCopy(4);
  copy.words[EventWord.frame] = 100;
  copy.words[EventWord.typeKindWeapon] = EventType.Explosion | (weapon << 16);
  copy.floats.set([500, y, 700], EventWord.position);
  copy.floats[EventWord.radius] = radius;
  copy.words[EventWord.epoch] = 1;
  copy.count = 1;
  return copy;
}

// A nuclear missile launched at frame 10 from (4, 25, 4), rising 2 elmos a frame.
function launch(keyframe = 10): ProjectileInstances {
  const out = new ProjectileInstances(8);
  out.data.set([4, 25 + 2 * (keyframe - 10), 4], ProjectileFloat.position);
  out.data.set([0, 2, 0], ProjectileFloat.velocity);
  out.data[ProjectileFloat.frame] = keyframe;
  out.data[ProjectileFloat.born] = 10;
  out.words[ProjectileFloat.kindWeapon] = ShotKind.Starburst | (1 << 16);
  out.slots = 1;
  return out;
}

function particlesAt(c: CloudInstances, time: number): number {
  c.build(time);
  return c.count;
}

test("a nuclear explosion is drawn as particles from its frame until its look's span", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  assert.equal(particlesAt(c, 99), 0);
  assert.ok(particlesAt(c, 101) > 20);
  assert.ok(particlesAt(c, 300) > 0);
  assert.equal(particlesAt(c, 101 + (BLAST_LOOKS[BlastLookIndex.nuke]?.span ?? 0)), 0);
});

test("a small explosion is no blast", () => {
  const c = clouds();
  c.takeEvents(explosion(0, 60), 1);
  assert.equal(particlesAt(c, 101), 0);
});

test("events of another epoch are not taken", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 2);
  assert.equal(particlesAt(c, 101), 0);
});

test("a blast read twice is drawn once", () => {
  const once = clouds();
  once.takeEvents(explosion(0, 350), 1);
  const twice = clouds();
  twice.takeEvents(explosion(0, 350), 1);
  twice.takeEvents(explosion(0, 350), 1);
  assert.equal(particlesAt(twice, 110), particlesAt(once, 110));
});

test("particles are placed the same way each time", () => {
  const a = clouds();
  const b = clouds();
  a.takeEvents(explosion(0, 640), 1);
  b.takeEvents(explosion(0, 640), 1);
  a.build(140);
  b.build(140);
  assert.deepEqual(
    a.data.subarray(0, a.count * PARTICLE_FLOATS),
    b.data.subarray(0, b.count * PARTICLE_FLOATS),
  );
});

test("thinned, a blast keeps its flashes and fire and loses its smoke", () => {
  const c = clouds();
  c.takeEvents(explosion(0, 640), 1);
  const full = particlesAt(c, 110);
  c.full = false;
  const thin = particlesAt(c, 110);
  const shapes = Array.from({ length: thin }, (_, i) => shapeOf(c, i));
  assert.ok(thin > 0 && thin < full, `${thin} of ${full}`);
  assert.ok(!shapes.includes(Shape.smoke));
});

function shapeOf(c: CloudInstances, i: number): number {
  return new Uint32Array(c.data.buffer)[i * PARTICLE_FLOATS + ParticleFloat.shape] as number;
}

test("the effect ring keeps a blast out of its flashes", () => {
  const effects = new EffectInstances(4);
  effects.blasts = clouds();
  effects.decode(explosion(1, 640), 1);
  effects.decode(explosion(0, 60), 1);
  assert.equal(effects.words[EffectFloat.type], EventType.None);
  assert.equal(effects.words[12 + EffectFloat.type], EventType.Explosion);
});

test("a nuclear launch raises a cloud on the ground below it while it is low", () => {
  const c = clouds();
  c.follow(launch(), 10);
  c.build(20);
  const lowest = Math.min(
    ...Array.from({ length: c.count }, (_, i) => c.data[i * PARTICLE_FLOATS + 1] as number),
  );
  assert.ok(c.count > 10);
  assert.ok(lowest < 60, `lowest particle at ${lowest}`);
});

test("a missile first seen after its turn raises no cloud", () => {
  const c = clouds();
  c.follow(launch(200), 200);
  assert.equal(particlesAt(c, 201), 0);
});

test("a launch emits nothing after its turn", () => {
  const c = clouds();
  c.follow(launch(), 10);
  c.follow(launch(15), 15); // the next keyframe: the turn at frame 15
  const turned = particlesAt(c, 40);
  const rising = clouds();
  rising.follow(launch(), 10);
  assert.ok(turned < particlesAt(rising, 40));
});

test("a restart empties the clouds", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  c.restart();
  assert.equal(particlesAt(c, 110), 0);
});

test("a projectile slot's launch is taken once", () => {
  const c = clouds();
  const shots = launch();
  c.follow(shots, 10);
  const first = particlesAt(c, 12);
  c.follow(shots, 12);
  assert.equal(particlesAt(c, 12), first);
  assert.equal(PROJECTILE_FLOATS, 12);
});

test("a launch keyframe a few frames after the rocket was made is its launch", () => {
  const c = clouds();
  c.follow(launch(13), 13);
  assert.ok(particlesAt(c, 20) > 10);
});

test("a launch whose missile is not in an earlier dump keeps its rise up to when it was seen", () => {
  const c = clouds();
  c.follow(launch(), 40); // the dump drawn: still rising at frame 40
  c.follow(new ProjectileInstances(8), 5); // an earlier dump, before the launch
  const rising = clouds();
  rising.follow(launch(), 40);
  assert.equal(particlesAt(c, 40), particlesAt(rising, 40));
});

test("ground flashes go to the particles on the ground, the rest face the camera", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  c.build(110);
  const shapes = Array.from({ length: c.count }, (_, i) => shapeOf(c, i));
  assert.ok(c.groundCount > 0);
  assert.ok(!shapes.includes(Shape.flash));
});
