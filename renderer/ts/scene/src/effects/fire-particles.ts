// The particles of the fires (fires.ts), as BAR's gadget gfx_fire_gl4.lua makes
// them: flames, smoke and embers, and those behind flying pieces (debris-trails.ts). A particle never changes once made: the
// vertex shader (webgpu's shaders/fire.wgsl) works out from its age where it
// is, how large and how bright, as the gadget's does. The gadget's random
// numbers are a hash here, so a picture is the same each time.
//
// The particles lie in rings, each with room for the longest life of what it
// holds: when the fires would give off more than a ring takes a frame, all give
// off less. Nothing is allocated per particle.

import { hash, unit } from "./random-hash.ts";
import { changedRuns } from "./smoke-trails.ts";

/** What a particle is (webgpu's shaders/fire.wgsl), in the order drawn. */
export const FireKind = { smoke: 0, flame: 1, ember: 2, trailSmoke: 3, trailFlame: 4 } as const;
export type FireKind = (typeof FireKind)[keyof typeof FireKind];

/**
 * Floats per particle (shaders/fire.wgsl `struct Particle`): where it starts (3), the frame it
 * was made, its velocity (3), life in frames, size, kind, seed, whether the fog hides it (1)
 * or it is drawn wherever it is (0), colour (3), opacity.
 */
export const FIRE_FLOATS = 16;
export const FireFloat = {
  position: 0,
  born: 3,
  velocity: 4,
  life: 7,
  size: 8,
  kind: 9,
  seed: 10,
  fogged: 11,
  colour: 12,
  alpha: 15,
} as const;

/** The rings, in the order drawn: smoke under flames under embers, and what flies over all of it. */
export const Ring = {
  treeSmoke: 0,
  wreckSmoke: 1,
  treeFlame: 2,
  wreckFlame: 3,
  ember: 4,
  trailSmoke: 5,
  trailFlame: 6,
} as const;
export type Ring = (typeof Ring)[keyof typeof Ring];

/** By ring: how many particles, the longest life (frames) of one, and what they are. */
const RINGS = [
  { capacity: 4096, span: 110, kind: FireKind.smoke },
  { capacity: 3072, span: 220, kind: FireKind.smoke },
  { capacity: 4096, span: 20, kind: FireKind.flame },
  { capacity: 1024, span: 40, kind: FireKind.flame },
  { capacity: 2048, span: 42, kind: FireKind.ember },
  { capacity: 4096, span: 68, kind: FireKind.trailSmoke },
  { capacity: 2048, span: 48, kind: FireKind.trailFlame },
] as const;
/** The rings whose particles are drawn only where the shown team sees now; a wreck's fire is chosen whole. */
const FOGGED = [true, false, true, false, true, true, true];
/** Particles kept on the GPU. */
export const FIRE_CAPACITY = RINGS.reduce((sum, ring) => sum + ring.capacity, 0);
/** The longest any particle lives. */
export const LONGEST_LIFE = Math.max(...RINGS.map((ring) => ring.span));
/** The first particle of each ring. */
const FIRST = RINGS.map((_, k) => RINGS.slice(0, k).reduce((sum, r) => sum + r.capacity, 0));

/** By kind: the share drawn when thinned (the low preset). */
const THINNED = [0, 0.5, 0.5, 0, 0];

/** What each of a particle's random numbers is for. */
export const Die = {
  where: 0,
  along: 1,
  along2: 2,
  angle: 3,
  away: 4,
  lift: 5,
  size: 6,
  life: 7,
  rise: 8,
  driftX: 9,
  driftZ: 10,
  green: 11,
  blue: 12,
  alpha: 13,
  seed: 14,
} as const;

/**
 * What a source says of the particle it makes: the point it starts within `radius` of, how
 * far it drifts, and factors on its kind's rise, size, life and opacity. Kept in an array
 * (`FireParticles.how`), as numbers passed on allocate.
 */
export const How = {
  x: 0,
  y: 1,
  z: 2,
  radius: 3,
  drift: 4,
  rise: 5,
  size: 6,
  life: 7,
  alpha: 8,
  // for the sources' own use: a share of a length, and a height above it
  along: 9,
  lift: 10,
  /** Particles a frame: of what is counted (count). */
  rate: 11,
} as const;

/** What burns: it says what it wants to give off in a frame, then makes its share of it. */
export interface FireSource {
  want(f: number, particles: FireParticles): void;
  lay(f: number, particles: FireParticles): void;
}

export class FireParticles {
  readonly data = new Float32Array(FIRE_CAPACITY * FIRE_FLOATS);
  /** Where was written since `mark`: runCount runs of (first particle, length). */
  readonly runs = new Int32Array(RINGS.length * 4);
  runCount = 0;
  /** The random numbers (0 to 1) of the particle being made. */
  readonly dice = new Float32Array(Object.keys(Die).length);

  /** What the source says of it (How). */
  readonly how = new Float32Array(Object.keys(How).length);

  private emptied = false; // since the last runs: all of it is written again
  private readonly lastMade = RINGS.map(() => Number.NEGATIVE_INFINITY); // the frame
  private readonly written = RINGS.map(() => 0);
  private readonly before = RINGS.map(() => 0);
  private readonly wanted = new Float32Array(RINGS.length);
  private readonly share = new Float32Array(RINGS.length); // of each ring's rates, this frame
  private readonly seeds = new Uint32Array(1); // where the next random numbers come from
  private readonly ringRun = new Int32Array(4);

  /** Every particle goes. */
  clear(): void {
    this.lastMade.fill(Number.NEGATIVE_INFINITY);
    this.data.fill(0);
    this.written.fill(0);
    this.emptied = true;
  }

  /** The particles to draw at frame `now`: up to the last ring that has one alive. */
  drawnAt(now: number): number {
    for (let k = RINGS.length - 1; k >= 0; k--) {
      const { capacity, span } = RINGS[k] as (typeof RINGS)[number];
      if (now - (this.lastMade[k] as number) <= span) return (FIRST[k] as number) + capacity;
    }
    return 0;
  }

  /** What is made from here on is what `findRuns` finds. */
  mark(): void {
    for (let k = 0; k < RINGS.length; k++) this.before[k] = this.written[k] as number;
  }

  /** Finds the runs written since `mark`; returns whether there are any. */
  findRuns(): boolean {
    this.runCount = 0;
    if (this.emptied) this.addRun(0, FIRE_CAPACITY);
    else for (let k = 0; k < RINGS.length; k++) this.addRuns(k);
    this.emptied = false;
    return this.runCount > 0;
  }

  private addRuns(k: number): void {
    const before = this.before[k] as number;
    const after = this.written[k] as number;
    if (after === before) return;
    const { capacity } = RINGS[k] as (typeof RINGS)[number];
    const count = changedRuns(before, after, capacity, this.ringRun);
    for (let r = 0; r < count; r++)
      this.addRun(
        (FIRST[k] as number) + (this.ringRun[r * 2] as number),
        this.ringRun[r * 2 + 1] as number,
      );
  }

  private addRun(first: number, length: number): void {
    this.runs[this.runCount * 2] = first;
    this.runs[this.runCount * 2 + 1] = length;
    this.runCount++;
  }

  /** A frame begins: nothing is wanted of it yet. */
  beginFrame(): void {
    this.wanted.fill(0);
  }

  /** Something burning would give off `rate` particles into a ring this frame. */
  want(ring: Ring, rate: number): void {
    this.wanted[ring] = (this.wanted[ring] as number) + rate;
  }

  /** All that is wanted is known: how much of it fits each ring. */
  shareOut(full: boolean): void {
    for (let k = 0; k < RINGS.length; k++) {
      const { capacity, span, kind } = RINGS[k] as (typeof RINGS)[number];
      const fits = Math.min(1, capacity / (span + 2) / ((this.wanted[k] as number) + 1e-6));
      this.share[k] = full ? fits : fits * (THINNED[kind] as number);
    }
  }

  /** The random numbers from here on follow from `seed`. */
  seed(seed: number): void {
    this.seeds[0] = hash(seed);
  }

  /** How many particles the rate in `how` gives this frame: its share's whole part, and one more by chance. */
  count(ring: Ring): number {
    this.roll();
    const rate = this.how[How.rate] as number;
    return Math.floor(rate * (this.share[ring] as number) + (this.dice[0] as number));
  }

  /** The next particle of a ring, made at frame f, its dice rolled: its first float. */
  make(ring: Ring, f: number): number {
    const { capacity, kind } = RINGS[ring] as (typeof RINGS)[number];
    const written = this.written[ring] as number;
    this.written[ring] = written + 1;
    const at = ((FIRST[ring] as number) + (written % capacity)) * FIRE_FLOATS;
    this.roll();
    this.data[at + FireFloat.born] = f;
    this.data[at + FireFloat.kind] = kind;
    this.data[at + FireFloat.seed] = this.dice[Die.seed] as number;
    this.data[at + FireFloat.fogged] = FOGGED[ring] ? 1 : 0;
    this.lastMade[ring] = f;
    return at;
  }

  /** Places a particle as `how` says. */
  place(at: number): void {
    const { data, dice, how } = this;
    const drift = how[How.drift] as number;
    const angle = (dice[Die.angle] as number) * Math.PI * 2;
    const away = Math.sqrt(dice[Die.away] as number) * (how[How.radius] as number);
    data[at] = (how[How.x] as number) + Math.cos(angle) * away;
    data[at + 1] = how[How.y] as number;
    data[at + 2] = (how[How.z] as number) + Math.sin(angle) * away;
    data[at + FireFloat.velocity] = ((dice[Die.driftX] as number) - 0.5) * drift;
    data[at + FireFloat.velocity + 2] = ((dice[Die.driftZ] as number) - 0.5) * drift;
  }

  /** A flame's rise, size, life and opacity, each times its factor in `how`, and its colour. */
  flame(at: number): void {
    const { data, dice, how } = this;
    data[at + FireFloat.velocity + 1] =
      (0.4 + (dice[Die.rise] as number) * 0.8) * (how[How.rise] as number);
    data[at + FireFloat.size] = (5 + 6 * (dice[Die.size] as number)) * (how[How.size] as number);
    data[at + FireFloat.life] = (8 + 12 * (dice[Die.life] as number)) * (how[How.life] as number);
    data[at + FireFloat.colour] = 1.55;
    data[at + FireFloat.colour + 1] = 1.55 * (0.37 + 0.22 * (dice[Die.green] as number));
    data[at + FireFloat.colour + 2] = 1.55 * (0.07 + 0.12 * (dice[Die.blue] as number));
    const dim = 0.82 + 0.18 * (dice[Die.alpha] as number);
    data[at + FireFloat.alpha] = 0.95 * dim * (how[How.alpha] as number);
  }

  /** A puff of smoke's size, life and opacity, each times its factor in `how`, and its grey. */
  smoke(at: number): void {
    const { data, dice, how } = this;
    data[at + FireFloat.velocity + 1] = 0.2 + 0.3 * (dice[Die.rise] as number);
    data[at + FireFloat.size] = (3 + 3.3 * (dice[Die.size] as number)) * (how[How.size] as number);
    data[at + FireFloat.life] = (40 + 70 * (dice[Die.life] as number)) * (how[How.life] as number);
    const tone = 0.25 + 1.1 * (dice[Die.green] as number);
    data[at + FireFloat.colour] = 0.3 * tone;
    data[at + FireFloat.colour + 1] = 0.28 * tone;
    data[at + FireFloat.colour + 2] = 0.26 * tone;
    data[at + FireFloat.alpha] = 0.2 * (how[How.alpha] as number);
  }

  /** The difference of two random numbers: -1 to 1, mostly near 0. */
  spread(): number {
    return (this.dice[Die.along] as number) - (this.dice[Die.along2] as number);
  }

  // Rolls the dice: a hash of the seed, and so on from there.
  private roll(): void {
    let seed = this.seeds[0] as number;
    for (let i = 0; i < this.dice.length; i++) {
      seed = hash(seed + 0x9e3779b9);
      this.dice[i] = unit(seed);
    }
    this.seeds[0] = seed;
  }
}
