import assert from "node:assert/strict";
import { test } from "node:test";
import { EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { bytesPerCall, FRAME_CALLS } from "../testing/alloc-meter.ts";
import { tableWith, thrown } from "../testing/debris.ts";
import { BLAST_LOOKS, BlastLookIndex } from "./blast-looks.ts";
import { CloudInstances, type GroundParticles, SMALL_ON_GROUND } from "./clouds.ts";
import { FLAT, PARTICLE_FLOATS, ParticleFloat, Shape } from "./particle-systems.ts";
import { ShardInstances } from "./shards.ts";
import {
  EffectFloat,
  EffectInstances,
  PROJECTILE_FLOATS,
  ProjectileFloat,
  ProjectileInstances,
} from "./shot-instances.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";

function weapon(id: number, kind: number, size: number, nuclear: boolean): WeaponDefInfo {
  return {
    id,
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
    name: `w${id}`,
    model: "",
  };
}

// Weapon 0 a cannon (death explosions), 1 a nuclear missile.
const WEAPONS = [weapon(0, ShotKind.Cannon, 2, false), weapon(1, ShotKind.Starburst, 33, true)];
const FLAT_MAP = { heights: new Float32Array(4).fill(20), width: 2, height: 2, squareSize: 8 };

/** Bytes a build may make: numbers handed to it. */
const BUDGET = 40;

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

function particlesAt(c: CloudInstances, time: number, sight: ShownSight = FULL_SIGHT): number {
  c.build(time, sight);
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

test("ordinary explosions are drawn in the style chosen, while they are tried out", () => {
  const c = clouds();
  c.takeEvents(explosion(0, 60), 1);
  c.ordinary = true;
  assert.ok(particlesAt(c, 104) > 0);
  assert.ok(!shapesOf(c.data, c.count).includes(Shape.jet));
  c.style = "dirt";
  c.build(104, FULL_SIGHT);
  assert.ok(shapesOf(c.data, c.count).includes(Shape.jet));
});

test("a style's large explosion takes the place of BAR's", () => {
  const c = clouds();
  c.takeEvents(explosion(0, 200), 1);
  assert.deepEqual(waves(c), 0);
  c.ordinary = true;
  c.style = "together";
  assert.deepEqual(waves(c), 1);
});

const waves = (c: CloudInstances): number => {
  c.build(104, FULL_SIGHT);
  return groundShapes(c).filter((shape) => shape === Shape.wave).length;
};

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
  a.build(140, FULL_SIGHT);
  b.build(140, FULL_SIGHT);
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
  return shapesOf(c.data, i + 1)[i] as number;
}

// The shape words of the first `count` particles of `data`.
function shapesOf(data: Float32Array, count: number): number[] {
  const words = new Uint32Array(data.buffer);
  return Array.from(
    { length: count },
    (_, i) => words[i * PARTICLE_FLOATS + ParticleFloat.shape] as number,
  );
}

const groundShapes = (c: CloudInstances): number[] =>
  [c.ground, c.smallGround].flatMap(({ data, count }) => shapesOf(data, count));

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
  c.build(20, FULL_SIGHT);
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

test("ground flashes and low flares go to the particles on the ground, high flares and clouds do not", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  c.build(110, FULL_SIGHT);
  const onGround = groundShapes(c);
  const others = shapesOf(c.data, c.count);
  assert.ok(onGround.includes(Shape.flash) && onGround.includes(Shape.flare | FLAT));
  assert.ok(others.includes(Shape.flare | FLAT) && others.includes(Shape.fire));
  assert.ok(!others.includes(Shape.flash));
});

// Sees nothing now; the explosions here are team 0's.
const BLIND: ShownSight = { allyTeam: 1, sees: () => false, owns: (team) => team !== 0 };
const BLIND_OWNER: ShownSight = { allyTeam: 1, sees: () => false, owns: (team) => team === 0 };

test("a blast out of sight is not drawn, unless the shown team made it", () => {
  const c = clouds();
  c.takeEvents(explosion(0, 240), 1);
  assert.equal(particlesAt(c, 110, BLIND), 0);
  assert.equal(c.groundCount, 0);
  assert.equal(particlesAt(c, 110, BLIND_OWNER), particlesAt(c, 110));
});

test("a nuclear blast out of sight shows its cloud without its flares", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  const all = particlesAt(c, 110);
  const blind = particlesAt(c, 110, BLIND);
  const shapes = Array.from({ length: blind }, (_, i) => shapeOf(c, i) & 0xff);
  assert.ok(blind > 0 && blind < all, `${blind} of ${all}`);
  assert.ok(shapes.includes(Shape.puff));
  assert.ok(!shapes.includes(Shape.flare));
  assert.ok(!groundShapes(c).includes(Shape.flare | FLAT));
});

test("a launch out of sight raises no cloud", () => {
  const c = clouds();
  c.follow(launch(), 10);
  assert.equal(particlesAt(c, 20, BLIND), 0);
});

const halfWidths = ({ data, count }: GroundParticles): number[] =>
  Array.from({ length: count }, (_, i) => data[i * PARTICLE_FLOATS + ParticleFloat.size] as number);

test("small flashes on the ground are apart from the large ones, which have more cells", () => {
  const c = clouds();
  c.takeEvents(explosion(0, 240), 1);
  c.build(103, FULL_SIGHT);
  const [large, small] = [halfWidths(c.ground), halfWidths(c.smallGround)];
  assert.ok(large.length > 0 && large.every((w) => w > SMALL_ON_GROUND), `${large}`);
  assert.ok(small.length > 0 && small.every((w) => w <= SMALL_ON_GROUND), `${small}`);
  assert.ok(c.ground.cells > c.smallGround.cells);
});

// `slots` pieces that fall 2 elmos a frame from (400, 40, 400), to be at height 20 at frame 110.
function falling(slots = 1): ProjectileInstances {
  const pieces = thrown({ born: 100, y: 40, slots });
  for (let slot = 0; slot < slots; slot++)
    pieces.data[slot * PROJECTILE_FLOATS + ProjectileFloat.velocity + 1] = -2;
  return pieces;
}

// The burst drawn at frame 111 of a piece gone from the table at frame `read`, over ground at `ground`.
function landing({
  sight = FULL_SIGHT,
  restart = false,
  ground = 20,
  next = {},
  read = 110,
  at = 111,
} = {}) {
  const heights = new Float32Array(4).fill(ground);
  const c = new CloudInstances({ ...FLAT_MAP, heights }, 8);
  const pieces = falling();
  if (restart) pieces.restart();
  c.takeLandings(pieces, tableWith(next), read);
  c.build(at, sight);
  return {
    count: c.count,
    ground: c.smallGround.count,
    x: c.smallGround.data[ParticleFloat.position] ?? 0,
    y: c.data[ParticleFloat.position + 1] ?? 0,
  };
}

test("a small burst shows where a piece of a unit lands", () => {
  const { count, ground, y } = landing();
  assert.deepEqual([count, ground], [5, 1]);
  assert.equal(landing({ next: { born: 110 } }).count, 5, "its slot taken by the next at once");
  assert.ok(Math.abs(y - 24) < 5, `${y}`);
});

test("a landing between two reads shows where and when it was, not where the table was read", () => {
  for (const read of [110, 112, 116])
    assert.ok(Math.abs(landing({ read }).x - 410) <= 1, `read at ${read}`);
  assert.equal(landing({ read: 1900, at: 1901 }).count, 0, "the page was hidden for a minute");
});

test("thinned, only the pieces that are drawn land with a burst", () => {
  const pieces = falling(200);
  const drawn = new ShardInstances();
  drawn.full = false;
  drawn.build(pieces, 105, FULL_SIGHT);
  const c = clouds();
  c.full = false;
  c.takeLandings(pieces, tableWith({}), 110);
  c.build(111, FULL_SIGHT);
  assert.ok(drawn.count > 0 && drawn.count < 200, `${drawn.count}`);
  assert.equal(c.smallGround.count, drawn.count);
});

test("a map without water has no explosions under water", () => {
  const c = clouds();
  c.setWeapons(WEAPONS, false);
  assert.equal(c.isBlast(0, 16, -40), false); // a plain flash, as on any ground
  const drawn = (y: number) => {
    c.restart();
    c.takeEvents(explosion(1, 640, y), 1);
    return particlesAt(c, 101);
  };
  assert.equal(drawn(-40), drawn(50));
});

test("hundreds of torpedoes leave a nuclear explosion there", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  const before = particlesAt(c, 300);
  for (let i = 0; i < 300; i++) {
    const torpedo = explosion(0, 16, -40);
    torpedo.floats[EventWord.position] = i;
    c.takeEvents(torpedo, 1);
  }
  assert.equal(particlesAt(c, 300), before);
});

test("an explosion under water looks the same after a seek, and drawing it makes no garbage", () => {
  const c = clouds();
  const blast = explosion(0, 16, -40);
  c.takeEvents(blast, 1);
  c.build(110.5, FULL_SIGHT);
  const drawn = () => Array.from(c.data.subarray(0, c.count * PARTICLE_FLOATS));
  const before = drawn();
  c.restart();
  c.takeEvents(blast, 1);
  c.build(110.5, FULL_SIGHT);
  assert.ok(before.length > 0);
  assert.deepEqual(drawn(), before);
  let time = 100;
  const bytes = bytesPerCall(
    () => {
      c.build(time, FULL_SIGHT);
      time = time > 130 ? 100 : time + 0.25;
    },
    FRAME_CALLS,
    BUDGET,
  );
  assert.ok(bytes < BUDGET, `${bytes} bytes per build, budget ${BUDGET}`);
});

test("hundreds of landings leave a nuclear explosion there", () => {
  const c = clouds();
  c.takeEvents(explosion(1, 640), 1);
  const before = particlesAt(c, 300);
  for (let read = 110; read < 120; read++) c.takeLandings(falling(200), tableWith({}), read);
  assert.ok(before > 0);
  assert.equal(particlesAt(c, 300), before);
});

test("no burst for a piece still flying, one before a seek, or one in deep water", () => {
  for (const none of [{ next: { born: 100 } }, { restart: true }, { ground: -50 }])
    assert.equal(landing(none).count, 0);
});

test("a landing out of sight shows only the team's own", () => {
  assert.equal(landing({ sight: BLIND }).count, 0);
  assert.equal(landing({ sight: BLIND_OWNER }).count, 5);
});
