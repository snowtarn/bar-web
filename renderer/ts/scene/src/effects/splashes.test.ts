import assert from "node:assert/strict";
import { test } from "node:test";
import { EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { UnitDefInfo, WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { bytesPerCall } from "../testing/alloc-meter.ts";
import { frameOf, type TestUnit } from "../testing/frames.ts";
import { CloudInstances } from "./clouds.ts";
import { ParticleFloat } from "./particle-systems.ts";
import { EffectFloat, EffectInstances } from "./shot-instances.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";
import { SPLASH_LOOKS, splashLook, splashMeasure } from "./splash-looks.ts";
import { Splashes } from "./splashes.ts";
import { WaterParticles } from "./water-particles.ts";

const FRAME = 100;
const EPOCH = 1;
const SEA = { heights: new Float32Array(4).fill(-50), width: 2, height: 2, squareSize: 8 };
const LAND = { ...SEA, heights: new Float32Array(4).fill(20) };
const NOWHERE: ShownSight = { allyTeam: 0, sees: () => false, owns: () => false };
/** A camera that has everything in the picture. */
const VIEW = {
  viewProjection: Float32Array.from({ length: 16 }, (_, i) => (i === 15 ? 1e6 : 0)),
  pixelsPerUnit: 1e9,
};

function weapon(about: Partial<WeaponDefInfo>): WeaponDefInfo {
  return {
    id: 0,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind: ShotKind.Cannon,
    colour: [1, 1, 1],
    size: 4,
    thickness: 1,
    areaOfEffect: 60,
    range: 600,
    name: "w",
    model: "",
    ...about,
  };
}
const CANNON = weapon({});
const NUKE = weapon({ kind: ShotKind.Starburst, areaOfEffect: 1280, nuclear: true });
const LASER = weapon({ kind: ShotKind.Laser });

function splashes(def = CANNON, { ground = SEA, hasWater = true } = {}): Splashes {
  const s = new Splashes(ground, 4);
  s.setWeapons([def], hasWater);
  s.setUnitDefs([{ footprintX: 32, footprintZ: 32 } as UnitDefInfo]);
  return s;
}

// A read of one explosion at (500, y, 0).
function explosion(y = 0): EventCopy {
  const copy = new EventCopy(4);
  copy.words[EventWord.frame] = FRAME;
  copy.words[EventWord.typeKindWeapon] = EventType.Explosion;
  copy.floats.set([500, y, 0], EventWord.position);
  copy.floats[EventWord.radius] = 640;
  copy.words[EventWord.epoch] = EPOCH;
  copy.count = 1;
  return copy;
}

function takes(s: Splashes, y = 0, units: TestUnit[] = []): boolean {
  s.takeEvents(explosion(y), EPOCH, frameOf(FRAME, units));
  return s.took(0);
}

function particlesAt(s: Splashes, time: number, sight = FULL_SIGHT): number {
  const out = new WaterParticles();
  s.build(time, sight, VIEW, out);
  return out.count;
}

test("a shot that goes off at the water's surface is a splash", () => {
  assert.ok(takes(splashes()));
});

test("no splash on land, on a dry map, high above the water or deep below it", () => {
  assert.ok(!takes(splashes(CANNON, { ground: LAND })));
  assert.ok(!takes(splashes(CANNON, { hasWater: false })));
  assert.ok(!takes(splashes(), 200));
  assert.ok(!takes(splashes(), -200));
});

test("a shot that hits a ship is no splash, one beside it is", () => {
  const ship = (x: number) => [{ id: 1, def: 0, x }];
  assert.ok(!takes(splashes(), 0, ship(510)));
  assert.ok(takes(splashes(), 0, ship(560)));
});

test("an aircraft over the water does not keep a shot from splashing", () => {
  assert.ok(takes(splashes(), 0, [{ id: 1, def: 0, x: 500, y: 150 }]));
});

test("lasers, fire and shots without a blast do not splash", () => {
  assert.equal(splashMeasure(LASER), 0);
  assert.equal(splashMeasure(weapon({ kind: ShotKind.Flame })), 0);
  assert.equal(splashMeasure(weapon({ areaOfEffect: 8 })), 0);
  assert.equal(splashMeasure(weapon({ name: "corsb_cor_seaadvbomb" })), 0);
});

test("the splash grows with the weapon's damage and area", () => {
  const nameOf = (def: WeaponDefInfo) => SPLASH_LOOKS[splashLook(def)]?.name;
  assert.equal(nameOf(weapon({ areaOfEffect: 16, size: 2.1 })), "tiny");
  assert.equal(nameOf(weapon({ areaOfEffect: 100, size: 2.1 })), "large");
  assert.equal(nameOf(NUKE), "large nuclear");
  assert.equal(nameOf(weapon({ areaOfEffect: 210, name: "cortron_cortron_weapon" })), "gigantic");
});

test("a splash shows from its frame until its look's span, the same at a time each time", () => {
  const s = splashes();
  takes(s);
  const { span } = SPLASH_LOOKS[splashLook(CANNON)] as (typeof SPLASH_LOOKS)[number];
  assert.equal(particlesAt(s, FRAME - 1), 0);
  const early = particlesAt(s, FRAME + 5);
  assert.ok(early > 10);
  assert.equal(particlesAt(s, FRAME + span), 0);
  assert.equal(particlesAt(s, FRAME + 5), early);
});

test("a splash out of sight is not shown, a nuclear blast's is", () => {
  const shown = (def: WeaponDefInfo) => {
    const s = splashes(def);
    takes(s);
    return particlesAt(s, FRAME + 5, NOWHERE) > 0;
  };
  assert.ok(!shown(CANNON));
  assert.ok(shown(NUKE));
});

test("a splash draws no explosion", () => {
  const s = splashes();
  const effects = new EffectInstances(4);
  effects.splashes = s;
  const clouds = new CloudInstances(SEA, 4);
  clouds.setWeapons([CANNON]);
  takes(s);
  effects.decode(explosion(), EPOCH);
  clouds.takeEvents(explosion(), EPOCH, s);
  clouds.build(FRAME + 5, FULL_SIGHT);
  assert.equal(effects.data[EffectFloat.type], EventType.None);
  assert.equal(clouds.count, 0);
});

test("flat foam lies on the water with a level axis", () => {
  const s = splashes();
  takes(s);
  const out = new WaterParticles();
  s.build(FRAME + 5, FULL_SIGHT, VIEW, out);
  const [x, y, z] = out.data.subarray(ParticleFloat.position);
  assert.deepEqual([x, y, z], [500, 1, 0]);
  const axis = ParticleFloat.shape + 2;
  assert.ok(Math.abs(Math.hypot(out.data[axis] ?? 0, out.data[axis + 1] ?? 0) - 1) < 1e-6);
});

test("a splash allocates nothing per particle", () => {
  const s = splashes(NUKE);
  takes(s);
  const out = new WaterParticles();
  let age = 5;
  const bytes = bytesPerCall(
    () => {
      age = 5 + ((age + 0.13) % 1);
      out.clear();
      s.build(FRAME + age, FULL_SIGHT, VIEW, out);
    },
    5000,
    160,
  );
  assert.ok(out.count > 80, `${out.count} particles`);
  assert.ok(bytes < 2 * out.count, `${bytes} bytes per frame`);
});

test("the low preset draws a splash with about half its spray", () => {
  const s = splashes(NUKE);
  takes(s);
  const countIn = (full: boolean) => {
    const out = new WaterParticles();
    out.full = full;
    s.build(FRAME + 20, FULL_SIGHT, VIEW, out);
    return out.count;
  };
  assert.ok(countIn(false) < 0.6 * countIn(true));
});
