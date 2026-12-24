import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Emitter,
  FLAT,
  PARTICLE_FLOATS,
  ParticleFloat,
  type ParticleSystem,
  placeParticle,
  ready,
  Shape,
  sizeAfter,
  systemSpan,
  travelled,
  UP,
} from "./particle-systems.ts";

const at = (x = 0, y = 0, z = 0, scale = 1): Emitter => ({
  x,
  y,
  z,
  dir: UP,
  scale,
  seed: 1,
  age: 0,
});

const rising: ParticleSystem = {
  shape: Shape.smoke,
  count: 1,
  life: 10,
  size: 5,
  growth: 1,
  speed: 2,
  colours: [1, 1, 1, 1, 0, 0, 0, 0],
};

function place(system: ParticleSystem, age: number, emitter = at()): Float32Array | null {
  const out = new Float32Array(PARTICLE_FLOATS);
  return placeParticle(ready(system), { ...emitter, age }, 7, out, 0) ? out : null;
}

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-4, `${a} is not ${b}`);

test("without drag a particle moves its speed each frame and gravity bends it", () => {
  assert.equal(travelled(2, 0, 1, 3), 6);
  // speeds 0, 0.5, 1.0: the engine moves before it adds gravity
  assert.equal(travelled(0, 0.5, 1, 3), 1.5);
});

test("drag slows a particle: speeds 4, 2, 1 with drag one half", () => {
  near(travelled(4, 0, 0.5, 3), 7);
});

test("the size grows by its growth and by its modulation each frame", () => {
  assert.equal(sizeAfter(5, 1, 1, 4), 9);
  near(sizeAfter(8, 0, 0.5, 2), 2);
});

test("the colour map is spread evenly over the life", () => {
  const colourAt = (age: number) =>
    place({ ...rising, life: 8, colours: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1] }, age)?.slice(4, 8);
  assert.deepEqual(colourAt(2), Float32Array.of(0.5, 0.5, 0.5, 0.5));
  assert.deepEqual(colourAt(6), Float32Array.of(0, 0, 0.5, 0.5));
});

test("a particle rises along the emit vector and grows", () => {
  const p = place(rising, 4, at(10, 20, 30));
  assert.ok(p);
  near(p[0] as number, 10);
  near(p[1] as number, 28);
  near(p[2] as number, 30);
  assert.equal(p[ParticleFloat.size], 9);
  near(p[ParticleFloat.colour] as number, 0.6);
});

test("a particle shows only within its life, after its delay", () => {
  assert.equal(place(rising, 10), null);
  assert.equal(place({ ...rising, delay: 5 }, 4), null);
  assert.ok(place({ ...rising, delay: 5 }, 5));
  assert.equal(systemSpan({ ...rising, delay: 5, lifeSpread: 3 }), 18);
});

test("a ninety degree emit angle sends particles out sideways", () => {
  const p = place({ ...rising, rot: 90 }, 4);
  assert.ok(p);
  near(p[1] as number, 0);
  near(Math.hypot(p[0] as number, p[2] as number), 8);
});

test("the scale multiplies sizes and distances, not the life", () => {
  const p = place(rising, 4, at(0, 0, 0, 2));
  assert.ok(p);
  near(p[1] as number, 16);
  assert.equal(p[ParticleFloat.size], 18);
});

test("a flat particle says so beside its shape", () => {
  const p = place({ ...rising, shape: Shape.ring, flat: true }, 1);
  assert.ok(p);
  const word = new Uint32Array(p.buffer)[ParticleFloat.shape];
  assert.equal(word, Shape.ring | FLAT);
});

test("the same seed places a particle the same way", () => {
  const spread = { ...rising, rot: 30, rotSpread: 60, speedSpread: 3 };
  assert.deepEqual(place(spread, 3), place(spread, 3));
});

test("a particle that adds is weighted by its alpha and hides nothing", () => {
  const p = place({ ...rising, adds: true, colours: [1, 0.5, 0, 0.5, 1, 0.5, 0, 0.5] }, 1);
  assert.ok(p);
  assert.deepEqual(
    [...p.subarray(ParticleFloat.colour, ParticleFloat.colour + 4)],
    [0.5, 0.25, 0, 0],
  );
});

test("a jet knows the way from its source to where it is", () => {
  const jet = place({ ...rising, shape: Shape.jet }, 3, at(10, 20, 30));
  const way = jet?.slice(ParticleFloat.shape + 1, ParticleFloat.shape + 4);
  assert.deepEqual([...(way ?? [])], [0, 6, 0]);
});

test("only a tinted particle has its weapon's colour", () => {
  const red = { ...at(), tint: [1, 0, 0] };
  const colourOf = (tinted: boolean) =>
    [...(place({ ...rising, tinted }, 0, red) ?? [])].slice(ParticleFloat.colour).slice(0, 3);
  assert.deepEqual(colourOf(true), [1, 0, 0]);
  assert.deepEqual(colourOf(false), [1, 1, 1]);
});
