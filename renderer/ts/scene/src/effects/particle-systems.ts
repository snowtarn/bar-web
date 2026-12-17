// Particles as BAR's effect definitions (CEGs) describe them, worked out on
// the CPU for any moment of their life. A system is the engine's
// CSimpleParticleSystem in BAR's own terms (count, life, size, growth, speed,
// drag, emit angle, gravity, colour map); every frame the engine moves each
// particle by its speed, then adds gravity and applies the drag, and grows its
// size, so where a particle is after n frames has a closed form, and a
// particle needs no state: its random numbers come from a hash of its seed.
//
// Colours are BAR's colour maps: premultiplied (r, g, b added to what is
// behind, alpha how much of it is hidden), spread evenly over the life.
import { hash, unit } from "./random-hash.ts";

/**
 * What a particle looks like (webgpu's shaders/cloud.wgsl, webgl2's shaders/cloud.frag): a
 * stand-in for one of BAR's particle textures, fitted to its colour and
 * coverage by distance from the middle (the textures are not fetched).
 */
export const Shape = {
  smoke: 0, // bigexplosmoke: grey, covering out to 0.6 of its size
  puff: 1, // smoke-ice-anim: a small soft puff in the middle third
  fire: 2, // flashside3, explo, dirt: bright in the middle, covering out to 0.6
  glow: 3, // glow2: a steep glow, covering out to 0.7
  flash: 4, // groundflash: white out to 0.4, fading by 0.9, covering all
  soft: 5, // graysmoke: a soft grey ball
  flare: 6, // exploflare: bright in the middle, covering most at a fifth out
  ring: 7, // a shock wave's thin edge
} as const;
export type Shape = (typeof Shape)[keyof typeof Shape];

/** A flag beside the shape: the particle lies flat on the ground (a ground flash). */
export const FLAT = 0x100;

export interface ParticleSystem {
  shape: Shape;
  /** Smoke and dust: left out when the clouds are thinned (low preset). */
  smoke?: boolean;
  /** Left out when the clouds are thinned, though not smoke (a second flash, a flare). */
  extra?: boolean;
  /** A square lying flat at its height (a flare pointing up), not facing the camera. */
  flat?: boolean;
  /**
   * Lying on the ground and following it (the engine draws ground flashes on
   * the terrain): drawn by the clouds' ground pass, its height only a lift.
   */
  ground?: boolean;
  /**
   * Added to what is behind by its alpha, hiding nothing: the engine draws
   * ground flashes with (source alpha, one), not premultiplied.
   */
  adds?: boolean;
  count: number;
  /** Frames after the source before the particles start. */
  delay?: number;
  /** Frames a particle lives: life + a random share of lifeSpread. */
  life: number;
  lifeSpread?: number;
  /** Half width (elmos) at the start, and its change each frame: size × sizeMod + growth. */
  size: number;
  sizeSpread?: number;
  growth?: number;
  sizeMod?: number;
  /** Elmos per frame at the start; the speed is multiplied by drag each frame. */
  speed?: number;
  speedSpread?: number;
  drag?: number;
  /** The emit angle from the emit vector, in degrees: rot + a random share of rotSpread. */
  rot?: number;
  rotSpread?: number;
  /** Added to the vertical speed each frame. */
  gravity?: number;
  /** Where particles start above the source, and how far apart on x and z (± spread). */
  height?: number;
  heightSpread?: number;
  spread?: number;
  /** BAR's colour map: r, g, b, a for each step, evenly over the life. */
  colours: readonly number[];
}

/** Floats per particle drawn: position (3), half width, colour (4), shape word, 3 unused. */
export const PARTICLE_FLOATS = 12;
export const ParticleFloat = { position: 0, size: 3, colour: 4, shape: 8 } as const;

export const UP: readonly [number, number, number] = [0, 1, 0];

/** Where a source emits from: its place, its emit vector, a size scale and a seed. */
export interface Emitter {
  x: number;
  y: number;
  z: number;
  dir: readonly [number, number, number];
  scale: number;
  seed: number;
}

/** How many frames at most a particle of `system` shows after its source. */
export function systemSpan(system: ParticleSystem): number {
  return (system.delay ?? 0) + system.life + (system.lifeSpread ?? 0);
}

// The i-th random number of particle `seed`, in [0, 1).
function random(seed: number, i: number): number {
  return unit(hash(seed * 16 + i));
}

/** The sum of d^k for k in [0, n) (n frames of drag d), n may be fractional. */
function dragSum(d: number, n: number): number {
  return d === 1 ? n : (1 - d ** n) / (1 - d);
}

/** How far a particle moves in n frames: start speed s, gravity g, drag d (the engine's order). */
export function travelled(s: number, g: number, d: number, n: number): number {
  if (d === 1) return s * n + (g * n * (n - 1)) / 2;
  const sum = dragSum(d, n);
  return s * sum + ((g * d) / (1 - d)) * (n - sum);
}

/** A particle's half width after n frames: size × mod + growth each frame. */
export function sizeAfter(size: number, growth: number, mod: number, n: number): number {
  if (mod === 1) return size + growth * n;
  const m = mod ** n;
  return size * m + (growth * (1 - m)) / (1 - mod);
}

/** The colour map at life share t (0..1) into out[at..at+4], as the engine's CColorMap. */
export function colourAt(
  colours: readonly number[],
  t: number,
  out: Float32Array,
  at: number,
): void {
  const steps = colours.length / 4;
  const x = Math.min(Math.max(t, 0), 1) * (steps - 1);
  const i = Math.min(Math.floor(x), steps - 2);
  const f = steps < 2 ? 0 : x - i;
  for (let c = 0; c < 4; c++) {
    const a = colours[i * 4 + c] as number;
    const b = steps < 2 ? a : (colours[(i + 1) * 4 + c] as number);
    out[at + c] = a + (b - a) * f;
  }
}

/**
 * Writes particle `seed` of `system` from `emitter`, `age` frames after the
 * source, at out[at..]: false if it has not started or is gone.
 */
export function placeParticle(
  system: ParticleSystem,
  emitter: Emitter,
  seed: number,
  age: number,
  out: Float32Array,
  at: number,
): boolean {
  const n = age - (system.delay ?? 0);
  const life = system.life + random(seed, 0) * (system.lifeSpread ?? 0);
  if (n < 0 || n >= life) return false;
  const k = emitter.scale;
  const speed = ((system.speed ?? 0) + random(seed, 1) * (system.speedSpread ?? 0)) * k;
  const rot = ((system.rot ?? 0) + random(seed, 2) * (system.rotSpread ?? 0)) * (Math.PI / 180);
  const azimuth = random(seed, 3) * Math.PI * 2;
  const drag = system.drag ?? 1;
  const along = travelled(speed, 0, drag, n);
  const rise = travelled(0, (system.gravity ?? 0) * k, drag, n);
  emitDirection(emitter.dir, rot, azimuth, direction);
  const spread = (system.spread ?? 0) * k;
  const start = ((system.height ?? 0) + random(seed, 4) * (system.heightSpread ?? 0)) * k;
  out[at] = emitter.x + direction[0] * along + (random(seed, 5) * 2 - 1) * spread;
  out[at + 1] = emitter.y + direction[1] * along + start + rise;
  out[at + 2] = emitter.z + direction[2] * along + (random(seed, 6) * 2 - 1) * spread;
  const size = (system.size + random(seed, 7) * (system.sizeSpread ?? 0)) * k;
  out[at + ParticleFloat.size] = Math.max(
    0,
    sizeAfter(size, (system.growth ?? 0) * k, system.sizeMod ?? 1, n),
  );
  colourAt(system.colours, n / life, out, at + ParticleFloat.colour);
  if (system.adds) addOnly(out, at + ParticleFloat.colour);
  shapeWords[0] = system.shape | (system.flat ? FLAT : 0);
  out[at + ParticleFloat.shape] = shapeFloat[0] as number;
  out[at + ParticleFloat.shape + 1] = random(seed, 8);
  return true;
}

// A colour (r, g, b, a) at out[at..] as one added by its alpha: (r a, g a, b a, 0).
function addOnly(out: Float32Array, at: number): void {
  const a = out[at + 3] as number;
  for (let c = 0; c < 3; c++) out[at + c] = (out[at + c] as number) * a;
  out[at + 3] = 0;
}

const direction = new Float32Array(3);
const shapeFloat = new Float32Array(1);
const shapeWords = new Uint32Array(shapeFloat.buffer);

// The engine's emit direction: `rot` from the emit vector `up`, turned by `azimuth` around it.
function emitDirection(
  up: readonly [number, number, number],
  rot: number,
  azimuth: number,
  out: Float32Array,
): void {
  const [ux, uy, uz] = up;
  // right = up × (up.y, up.z, -up.x); forward = up × right
  const rx = uy * -ux - uz * uz;
  const ry = uz * uy - ux * -ux;
  const rz = ux * uz - uy * uy;
  const fx = uy * rz - uz * ry;
  const fy = uz * rx - ux * rz;
  const fz = ux * ry - uy * rx;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const ca = Math.cos(azimuth);
  const sa = Math.sin(azimuth);
  const x = ux * c - (rx * ca - fx * sa) * s;
  const y = uy * c - (ry * ca - fy * sa) * s;
  const z = uz * c - (rz * ca - fz * sa) * s;
  const length = Math.hypot(x, y, z) || 1;
  out[0] = x / length;
  out[1] = y / length;
  out[2] = z / length;
}
