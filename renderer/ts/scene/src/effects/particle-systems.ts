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
  spark: 8, // a hot streak along its motion
  billow: 9, // lumpy smoke lit by the sun, its colour the fire in it
  dust: 10, // the same in the ground's own colour
  earth: 11, // dust as bright against the ground as r, as grey as g
  jet: 12, // dirt thrown up: a ragged plume from its source to where it is
  clod: 13, // a tumbling lump of earth
  chip: 14, // a tumbling piece of metal, glowing by r
  wave: 15, // a shock wave's ring of dust on the ground
} as const;
export type Shape = (typeof Shape)[keyof typeof Shape];

/** A flag beside the shape: the particle lies flat at its own height, not on the ground itself. */
export const FLAT = 0x100;

/** How the particles of a system start, move, grow and change colour. */
export interface ParticleMotion {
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

export interface ParticleSystem extends ParticleMotion {
  shape: Shape;
  /** Smoke and dust: left out when the clouds are thinned (low preset). */
  smoke?: boolean;
  /** Left out when the clouds are thinned, though not smoke (a second flash, a flare). */
  extra?: boolean;
  /** A square lying flat at its height (a flare pointing up), not facing the camera. */
  flat?: boolean;
  /**
   * Lying on the ground and following it (the engine draws ground flashes on
   * the terrain): drawn by the clouds' ground pass, with `flat` at its height above it.
   */
  ground?: boolean;
  /**
   * Added to what is behind by its alpha, hiding nothing: the engine draws
   * ground flashes with (source alpha, one), not premultiplied.
   */
  adds?: boolean;
  /** In the colour of its weapon. */
  tinted?: boolean;
  /** Drawn only in sight, also of a blast that all players see (BAR's alwaysvisible is off). */
  onlyInSight?: boolean;
}

/**
 * A system to place particles from: its numbers in arrays (`Motion` says where). Read from the fields of
 * objects, of which some have some fields and some others, a number is a new object at each read.
 */
export type Ready<System extends ParticleMotion> = System & {
  readonly motion: Float64Array;
  readonly shades: Float64Array;
};

const MOTION = [
  ["delay", 0],
  ["life", 0],
  ["lifeSpread", 0],
  ["size", 0],
  ["sizeSpread", 0],
  ["growth", 0],
  ["sizeMod", 1],
  ["speed", 0],
  ["speedSpread", 0],
  ["drag", 1],
  ["rot", 0],
  ["rotSpread", 0],
  ["gravity", 0],
  ["height", 0],
  ["heightSpread", 0],
  ["spread", 0],
] as const satisfies readonly (readonly [keyof ParticleMotion, otherwise: number])[];
type MotionName = (typeof MOTION)[number][0];
const Motion = Object.fromEntries(MOTION.map(([name], i) => [name, i])) as Record<
  MotionName,
  number
>;

export const ready = <System extends ParticleMotion>(system: System): Ready<System> => ({
  ...system,
  motion: Float64Array.from(MOTION, ([name, otherwise]) => system[name] ?? otherwise),
  shades: Float64Array.from(system.colours),
});

/** Floats per particle drawn: position (3), half width, colour (4), shape word, 3 unused. */
export const PARTICLE_FLOATS = 12;
export const ParticleFloat = { position: 0, size: 3, colour: 4, shape: 8 } as const;

export const UP: readonly [number, number, number] = [0, 1, 0];

/**
 * Where a source emits from: its place, its emit vector, a size scale and a seed, and how many frames
 * ago it did. (The age is in here, not an argument: a fraction passed to a function is an object.)
 */
export interface Emitter {
  x: number;
  y: number;
  z: number;
  dir: readonly [number, number, number];
  scale: number;
  seed: number;
  age: number;
  /** The colour of its weapon, for the systems in it (none: white). */
  tint?: ArrayLike<number>;
}

/** How many frames at most a particle of `system` shows after its source. */
export function systemSpan(system: ParticleMotion): number {
  return (system.delay ?? 0) + system.life + (system.lifeSpread ?? 0);
}

/** Random numbers of a particle: 0 to 8 are used here, the rest are for who places it. */
export const RANDOMS = 12;

/**
 * The random numbers in [0, 1) of the particle placed last (rollParticle). In an array: returned one
 * by one from a function each would be an object of its own.
 */
export const randoms = new Float64Array(RANDOMS);

/** The seed of particle `n` of a source: small enough for V8 to pass it without an object. */
export function particleSeed(n: number): number {
  return hash(n) & 0xfffffff; // all that rollParticle uses of it
}

/** Fills `randoms` from number `from` on with those of particle `seed`: the same for a seed each time. */
function rollParticle(seed: number, from: number, to: number): void {
  for (let i = from; i < to; i++) randoms[i] = unit(hash(seed * 16 + i));
}

/** Of the particle placed last: the frames it has lived, and which share of its life that is. */
export const lived = new Float64Array(2);
export const Lived = { frames: 0, share: 1 } as const;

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

/**
 * Writes particle `seed` of `system` from `emitter` at out[at..]: false if it
 * has not started or is gone.
 */
export function placeParticle(
  system: Ready<ParticleSystem>,
  emitter: Emitter,
  seed: number,
  out: Float32Array,
  at: number,
): boolean {
  if (!moveParticle(system, emitter, seed, out, at)) return false;
  if (system.tinted && emitter.tint) tintBy(emitter.tint, out, at + ParticleFloat.colour);
  if (system.adds) addOnly(out, at + ParticleFloat.colour);
  writeShape(system.shape | (system.flat ? FLAT : 0), out, at);
  if (system.shape === Shape.spark) writeStreak(system.motion, emitter, out, at);
  if (system.shape === Shape.jet) writePlume(emitter, out, at);
  return true;
}

function tintBy(tint: ArrayLike<number>, out: Float32Array, at: number): void {
  for (let c = 0; c < 3; c++) out[at + c] = (out[at + c] as number) * (tint[c] as number);
}

// Where the plume of the particle placed last comes from: the way from there to it (x, y, z, in place of
// its random number, which goes where its blue would be).
function writePlume({ x, y, z }: Emitter, out: Float32Array, at: number): void {
  const to = at + ParticleFloat.shape + 1;
  out[at + ParticleFloat.colour + 2] = randoms[8] as number;
  out[to] = (out[at] as number) - x;
  out[to + 1] = (out[at + 1] as number) - y;
  out[to + 2] = (out[at + 2] as number) - z;
}

/** Writes the latest particle's shape word and its own random number (for the shape's noise). */
export function writeShape(word: number, out: Float32Array, at: number): void {
  shapeWords[0] = word;
  out[at + ParticleFloat.shape] = shapeFloat[0] as number;
  out[at + ParticleFloat.shape + 1] = randoms[8] as number;
}

/** Frames of its way a spark's streak shows. */
const STREAK = 1.7;

// The streak of the particle placed last, behind it (x, y, z, in place of its random number).
function writeStreak(
  motion: Float64Array,
  { scale }: Emitter,
  out: Float32Array,
  at: number,
): void {
  const n = lived[Lived.frames] as number;
  const drag = motion[Motion.drag] as number;
  const speed =
    ((motion[Motion.speed] as number) +
      (randoms[1] as number) * (motion[Motion.speedSpread] as number)) *
    scale *
    drag ** n;
  const fall = (motion[Motion.gravity] as number) * scale * dragSum(drag, n);
  const to = at + ParticleFloat.shape + 1;
  for (let c = 0; c < 3; c++)
    out[to + c] = ((direction[c] as number) * speed + (c === 1 ? fall : 0)) * STREAK;
}

/**
 * Writes the place, half width and colour of particle `seed` of `system` at out[at..]: false if it has
 * not started or is gone. Each step leaves its numbers in an array for the next: see Emitter.
 */
export function moveParticle(
  { motion, shades }: Ready<ParticleMotion>,
  emitter: Emitter,
  seed: number,
  out: Float32Array,
  at: number,
): boolean {
  rollParticle(seed, 0, 1);
  if (!lives(motion, emitter)) return false;
  rollParticle(seed, 1, RANDOMS);
  aim(motion, emitter);
  writePlace(motion, emitter, out, at);
  writeSize(motion, emitter, out, at + ParticleFloat.size);
  writeColour(shades, out, at + ParticleFloat.colour);
  return true;
}

// Whether the particle rolled lives now; `lived` says how long.
function lives(motion: Float64Array, emitter: Emitter): boolean {
  const n = emitter.age - (motion[Motion.delay] as number);
  const life =
    (motion[Motion.life] as number) +
    (randoms[0] as number) * (motion[Motion.lifeSpread] as number);
  lived[Lived.frames] = n;
  lived[Lived.share] = n / life;
  return n >= 0 && n < life;
}

function writePlace(
  motion: Float64Array,
  { x, y, z, scale }: Emitter,
  out: Float32Array,
  at: number,
): void {
  const n = lived[Lived.frames] as number;
  const drag = motion[Motion.drag] as number;
  const speed =
    ((motion[Motion.speed] as number) +
      (randoms[1] as number) * (motion[Motion.speedSpread] as number)) *
    scale;
  const along = travelled(speed, 0, drag, n);
  const rise = travelled(0, (motion[Motion.gravity] as number) * scale, drag, n);
  const spread = (motion[Motion.spread] as number) * scale;
  const start =
    ((motion[Motion.height] as number) +
      (randoms[4] as number) * (motion[Motion.heightSpread] as number)) *
    scale;
  out[at] = x + (direction[0] as number) * along + ((randoms[5] as number) * 2 - 1) * spread;
  out[at + 1] = y + (direction[1] as number) * along + start + rise;
  out[at + 2] = z + (direction[2] as number) * along + ((randoms[6] as number) * 2 - 1) * spread;
}

function writeSize(motion: Float64Array, { scale }: Emitter, out: Float32Array, at: number): void {
  const size =
    ((motion[Motion.size] as number) +
      (randoms[7] as number) * (motion[Motion.sizeSpread] as number)) *
    scale;
  const growth = (motion[Motion.growth] as number) * scale;
  out[at] = Math.max(
    0,
    sizeAfter(size, growth, motion[Motion.sizeMod] as number, lived[Lived.frames] as number),
  );
}

// The colour map at the share of its life the particle has lived, as the engine's CColorMap.
function writeColour(shades: Float64Array, out: Float32Array, at: number): void {
  const steps = shades.length / 4;
  const x = Math.min(Math.max(lived[Lived.share] as number, 0), 1) * (steps - 1);
  const i = Math.min(Math.floor(x), steps - 2);
  const f = steps < 2 ? 0 : x - i;
  for (let c = 0; c < 4; c++) {
    const a = shades[i * 4 + c] as number;
    const b = steps < 2 ? a : (shades[(i + 1) * 4 + c] as number);
    out[at + c] = a + (b - a) * f;
  }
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

// The engine's emit direction, into `direction`: the particle's emit angle from the emit vector, turned
// around it at random.
function aim(motion: Float64Array, { dir }: Emitter): void {
  const degrees =
    (motion[Motion.rot] as number) + (randoms[2] as number) * (motion[Motion.rotSpread] as number);
  const rot = degrees * (Math.PI / 180);
  const azimuth = (randoms[3] as number) * Math.PI * 2;
  const ux = dir[0];
  const uy = dir[1];
  const uz = dir[2];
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
  const length = Math.sqrt(x * x + y * y + z * z) || 1;
  direction[0] = x / length;
  direction[1] = y / length;
  direction[2] = z / length;
}
