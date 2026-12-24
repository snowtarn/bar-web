// Large explosions and launch clouds, as BAR's particle effects (CEGs) draw
// them: each frame the particles alive at the time drawn are worked out on
// the CPU from their sources (particle-systems.ts) into one array of
// camera-facing or flat quads and one of squares on the ground, the same for both backends.
//
// Sources: a blast for each explosion whose look is one (blast-looks.ts),
// taken from the events as they are read; a launch for each nuclear missile
// seen in its vertical rise (launch-looks.ts), whose ground clouds and puffs
// follow from its launch keyframe (the rise is one keyframe: the engine adds
// the rocket's acceleration before every move, as the interface's motion rule
// does) until its next keyframe, the turn; a small burst where a piece of a
// dying unit lands (debris-burst.ts), when its projectile is gone. Sources are
// kept in two rings, the landings and torpedoes' explosions in one of their own, as a battle has hundreds
// of them, and dropped when their last particle is gone; a restart (time did
// not follow on) empties both. Thinned (the low preset), a blast is
// its first ground flash and its fire: no smoke, dust, flares or launch clouds.
//
// With a team's view shown, a particle system is drawn while its source is in sight, as the
// engine tests each. The team's own blasts show anywhere, and so does most of a nuclear or
// reactor blast (blast-looks.ts): BAR has all players see it.
// Nothing is allocated per frame.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  PROJECTILE_RECORD_WORDS,
  ProjectileFlags,
  ProjectileWord,
  ShotKind,
} from "../reader/layout.ts";
import { type KeyframeLayout, projectileMotion } from "../reader/projectile-motion.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy, ProjectileCopy } from "../reader/shot-copies.ts";
import { heightAt } from "../terrain/heights.ts";
import { BLAST_CAUSES, type BlastCause, blastCause, isDeath } from "./blast-causes.ts";
import {
  BLAST_LOOKS,
  type BlastLook,
  BlastLookIndex,
  blastLook,
  blastScale,
  lookScale,
  seenByAll,
  UNDER_WATER,
} from "./blast-looks.ts";
import { BLAST_STYLES, type BlastStyleName } from "./blast-styles.ts";
import { emitsAt, LAUNCH_LOOKS, type LaunchLook, launchLook } from "./launch-looks.ts";
import {
  type Emitter,
  PARTICLE_FLOATS,
  ParticleFloat,
  type ParticleSystem,
  particleSeed,
  placeParticle,
  type Ready,
  UP,
} from "./particle-systems.ts";
import { motionAt } from "./projectile-pose.ts";
import { hash } from "./random-hash.ts";
import { pieceSeed, pieceShows } from "./shards.ts";
import {
  PROJECTILE_FLOATS,
  ProjectileFloat,
  type ProjectileInstances,
  type Splashed,
} from "./shot-instances.ts";
import type { ShownSight } from "./sight-watch.ts";

/** Blasts and launches kept at once. */
export const BLAST_CAPACITY = 256;
/** Landings and torpedoes' explosions kept at once, after those. */
export const SMALL_CAPACITY = 768;
/** Ordinary explosions kept at once, after those. */
export const ORDINARY_CAPACITY = 1024;
const SOURCE_CAPACITY = BLAST_CAPACITY + SMALL_CAPACITY + ORDINARY_CAPACITY;
/** Particles drawn at most (the oldest sources' last). */
export const PARTICLE_CAPACITY = 16384;
/** A particle on the ground is drawn as this many cells a side, following the terrain. */
export const GROUND_CELLS = 24;
/** A small one, up to this half width (elmos), needs fewer: its cells are no larger than a large one's. */
export const SMALL_ON_GROUND = 128;
export const SMALL_GROUND_CELLS = 12;
/** Particles on the ground (ground flashes, shock waves, low flares) drawn at most. */
export const GROUND_CAPACITY = 1024;

/** Floats per source: kind, look, frame, seed, place (3), scale, then a launch's keyframe or a blast's team. */
const SOURCE_FLOATS = 25;
const S = {
  kind: 0,
  look: 1,
  frame: 2, // a blast's event frame; a launch's first frame
  seed: 3,
  x: 4, // a blast's centre; a launch's ground below it (x, ground, z)
  y: 5,
  z: 6,
  scale: 7,
  key: 8, // a launch's keyframe: frame, position (3), velocity (3), acceleration (3)
  riseEnd: 18, // the frame its next keyframe starts (its turn); Infinity while rising
  slot: 19,
  seen: 20, // a launch: the last frame its projectile was seen rising
  team: 21, // a blast's
  forAll: 22, // a blast: 1 if BAR has all players see it
  weapon: 23, // a blast's, and its damage radius
  radius: 24,
} as const;
/** Where a launch's keyframe (from S.key on) holds its vectors. */
const LAUNCH_KEY_LAYOUT: KeyframeLayout = { position: 1, velocity: 4, acceleration: 7 };

const NONE = 0;
const BLAST = 1;
const LAUNCH = 2;

/** A rocket's launch keyframe is at most this many frames after it was made (the engine's: 3). */
const LAUNCH_KEYFRAME = 15;

/** Frames until a landing's burst is over. */
const LANDING_SPAN = (BLAST_LOOKS[BlastLookIndex.debris] as { span: number }).span;

/** A launch's puffs stop when its motion leans more than this from the vertical (cosine). */
const VERTICAL = 0.9;

/** Particles on the ground that are drawn with as many cells a side. */
export class GroundParticles {
  readonly data = new Float32Array(GROUND_CAPACITY * PARTICLE_FLOATS);
  count = 0;
  readonly cells: number;

  constructor(cells: number) {
    this.cells = cells;
  }

  /** Takes the last particle of `from`. */
  takeLast(from: GroundParticles): void {
    const at = --from.count * PARTICLE_FLOATS;
    const to = this.count++ * PARTICLE_FLOATS;
    for (let k = 0; k < PARTICLE_FLOATS; k++) this.data[to + k] = from.data[at + k] as number;
  }
}

export class CloudInstances implements Growable {
  /** The particles to draw (particle-systems.ts PARTICLE_FLOATS each). */
  readonly data = new Float32Array(PARTICLE_CAPACITY * PARTICLE_FLOATS);
  count = 0;
  /** The particles on the ground, drawn following the terrain: the large ones, then the small. */
  readonly ground = new GroundParticles(GROUND_CELLS);
  readonly smallGround = new GroundParticles(SMALL_GROUND_CELLS);
  /** Builds so far (a backend uploads when this changes). */
  builds = 0;
  /** Smoke, dust and launch clouds are drawn (off: thinned). */
  full = true;
  /** Ordinary explosions are drawn as particles here (a look being tried out). */
  ordinary = false;
  /** Which style they, and large ones, are drawn in. */
  style: BlastStyleName = "fire";

  private readonly sources = new Float32Array(SOURCE_CAPACITY * SOURCE_FLOATS);
  private blasts = 0; // taken since the last restart, with the launches
  private ordinaries = 0;
  private small = 0; // landings and torpedoes' explosions
  private launchOf = new Int8Array(0);
  private looks: (WeaponDefInfo | undefined)[] = [];
  private tints: Float32Array[] = [];
  private hasWater = true;
  // By projectile slot: the frame its projectile was made (a launch is taken once).
  private bornOf: Float32Array;
  private readonly emitter: Emitter & { dir: [number, number, number] } = {
    x: 0,
    y: 0,
    z: 0,
    dir: [0, 1, 0],
    scale: 1,
    seed: 0,
    age: 0,
  };
  private readonly point = new Float32Array(6);
  private readonly heightmap: Heightmap;

  constructor(heightmap: Heightmap, slots = MIN_SLOTS) {
    this.heightmap = heightmap;
    this.bornOf = new Float32Array(slots).fill(Number.NaN);
  }

  /** The weapons; nothing goes off under water on a map without it. */
  setWeapons(defs: readonly WeaponDefInfo[], hasWater = true): void {
    this.hasWater = hasWater;
    this.looks = [...defs];
    this.tints = defs.map(({ colour }) => tintOf(colour));
    this.launchOf = Int8Array.from(defs, launchLook);
  }

  /** The particles on the ground, of both sizes. */
  get groundCount(): number {
    return this.ground.count + this.smallGround.count;
  }

  private clear(): void {
    this.count = 0;
    this.ground.count = 0;
    this.smallGround.count = 0;
  }

  /** Makes room for `slots` projectile slots. */
  reserve(slots: number): void {
    this.bornOf = grown(this.bornOf, slots, 1, Number.NaN);
  }

  /** Whether an explosion of `weapon` with damage radius `radius` at height `y` is drawn here. */
  isBlast(weapon: number, radius: number, y: number): boolean {
    return this.lookOf(weapon, radius, y) >= 0;
  }

  private lookOf(weapon: number, radius: number, y: number): number {
    return blastLook(this.looks[weapon], radius, this.hasWater ? y : Math.max(y, 0));
  }

  /** Time did not follow on: the sources go. */
  restart(): void {
    this.sources.fill(NONE);
    this.blasts = 0;
    this.small = 0;
    this.ordinaries = 0;
    this.bornOf.fill(Number.NaN);
    this.clear();
    this.builds++;
  }

  /** Takes the blasts among the latest read's events of `epoch` that are no splashes. */
  takeEvents(copy: EventCopy, epoch: number, splashes: Splashed | null = null): void {
    for (let i = 0; i < copy.count; i++) {
      if (splashes?.took(i)) continue;
      const at = i * EVENT_RECORD_WORDS;
      if (copy.words[at + EventWord.epoch] !== epoch) continue;
      const packed = copy.words[at + EventWord.typeKindWeapon] as number;
      if ((packed & 0xff) !== EventType.Explosion) continue;
      this.takeBlast(copy, at, packed >>> 16);
    }
  }

  private takeBlast(copy: EventCopy, at: number, weapon: number): void {
    const radius = copy.floats[at + EventWord.radius] as number;
    const y = copy.floats[at + EventWord.position + 1] as number;
    const look = this.takenLook(weapon, radius, y);
    if (look < 0) return;
    const frame = (copy.words[at + EventWord.frame] as number) | 0;
    const x = copy.floats[at + EventWord.position] as number;
    const z = copy.floats[at + EventWord.position + 2] as number;
    if (this.hasBlast(frame, x, z)) return; // published again, or read again from another dump
    const seed = hash(frame * 7919 + Math.round(x) * 31 + Math.round(z));
    const s =
      look === BlastLookIndex.smallUnderwater
        ? this.nextSmall(look, frame, seed)
        : look >= BlastLookIndex.ordinary
          ? this.nextOrdinary(look, frame, seed)
          : this.nextSource(BLAST, look, frame, seed);
    this.sources[s + S.x] = x;
    this.sources[s + S.y] = y;
    this.sources[s + S.z] = z;
    const teamFlags = copy.words[at + EventWord.teamFlagsDuration] as number;
    this.sources[s + S.team] = teamFlags & 0xff;
    this.sources[s + S.forAll] = seenByAll(this.looks[weapon], (teamFlags >>> 8) & 0xff) ? 1 : 0;
    this.sources[s + S.weapon] = weapon;
    this.sources[s + S.radius] = radius;
    this.sources[s + S.scale] = look < BlastLookIndex.ordinary ? blastScale(look, radius) : 1;
  }

  // The look of a blast or an ordinary explosion, or -1.
  private takenLook(weapon: number, radius: number, y: number): number {
    const blast = this.lookOf(weapon, radius, y);
    if (blast >= 0) return blast;
    const cause = blastCause(this.looks[weapon], radius);
    return cause ? BlastLookIndex.ordinary + BLAST_CAUSES.indexOf(cause) : -1;
  }

  private hasBlast(frame: number, x: number, z: number): boolean {
    const src = this.sources;
    for (let s = 0; s < SOURCE_CAPACITY * SOURCE_FLOATS; s += SOURCE_FLOATS)
      if (
        src[s + S.kind] === BLAST &&
        src[s + S.frame] === frame &&
        src[s + S.x] === Math.fround(x) &&
        src[s + S.z] === Math.fround(z)
      )
        return true;
    return false;
  }

  /**
   * Takes the nuclear missiles seen in their launch keyframe, and their
   * turns, from `projectiles` as at simulation frame `frame`.
   */
  follow(projectiles: ProjectileInstances, frame: number): void {
    const slots = Math.min(projectiles.slots, this.bornOf.length);
    for (let slot = 0; slot < slots; slot++) {
      const at = slot * PROJECTILE_FLOATS;
      const word = projectiles.words[at + ProjectileFloat.kindWeapon] as number;
      if ((word & 0xffff) === 0) continue;
      const look = this.launchOf[word >>> 16] ?? -1;
      if (look < 0) continue;
      const born = projectiles.data[at + ProjectileFloat.born] as number;
      if (this.bornOf[slot] === born) continue;
      this.bornOf[slot] = born;
      if ((projectiles.data[at + ProjectileFloat.frame] as number) <= born + LAUNCH_KEYFRAME)
        this.takeLaunch(projectiles.data, at, slot, look, born);
    }
    this.followTurns(projectiles, frame);
  }

  /**
   * Takes the pieces of dying units among `shots`, as last decoded, that are gone from the table
   * read since, `next`, as at simulation frame `frame`: called before that is decoded, as a slot
   * may hold another projectile at once.
   */
  takeLandings(shots: ProjectileInstances, next: ProjectileCopy, frame: number): void {
    for (let slot = 0; slot < shots.slots; slot++) {
      const at = slot * PROJECTILE_FLOATS;
      const kind = (shots.words[at + ProjectileFloat.kindWeapon] as number) & 0xffff;
      const born = shots.data[at + ProjectileFloat.born] as number;
      if (kind === ShotKind.Debris && !holds(next, slot, born)) this.land(shots, slot, frame);
    }
  }

  // A piece that is not drawn (the low preset leaves some out) lands unseen.
  private land(shots: ProjectileInstances, slot: number, frame: number): void {
    const born = shots.data[slot * PROJECTILE_FLOATS + ProjectileFloat.born] as number;
    const seed = pieceSeed(born, slot);
    if (!pieceShows(seed, this.full)) return;
    const p = this.point;
    let last = frame - 1; // the last frame it flew: the read before may be long ago
    while (!this.flies(shots, slot, last)) if (--last < frame - LANDING_SPAN) return;
    motionAt(shots.data, slot, last + 1, p);
    const ground = heightAt(this.heightmap, p[0] as number, p[2] as number);
    if (ground < UNDER_WATER) return;
    const s = this.nextSmall(BlastLookIndex.debris, last, seed);
    const src = this.sources;
    src[s + S.x] = p[0] as number;
    src[s + S.y] = Math.max(p[1] as number, ground);
    src[s + S.z] = p[2] as number;
    src[s + S.scale] = 1;
    src[s + S.team] = shots.team[slot] as number;
    src[s + S.forAll] = 0;
  }

  // Whether the piece in `slot` was over the ground at frame f.
  private flies(shots: ProjectileInstances, slot: number, f: number): boolean {
    const p = this.point;
    motionAt(shots.data, slot, f, p);
    return (p[1] as number) >= heightAt(this.heightmap, p[0] as number, p[2] as number);
  }

  private takeLaunch(
    data: Float32Array,
    at: number,
    slot: number,
    look: number,
    born: number,
  ): void {
    const s = this.nextSource(LAUNCH, look, born, hash(born * 7919 + slot));
    const src = this.sources;
    src[s + S.key] = data[at + ProjectileFloat.frame] as number;
    for (let c = 0; c < 3; c++) {
      src[s + S.key + 1 + c] = data[at + ProjectileFloat.position + c] as number;
      src[s + S.key + 4 + c] = data[at + ProjectileFloat.velocity + c] as number;
      src[s + S.key + 7 + c] = data[at + ProjectileFloat.acceleration + c] as number;
    }
    src[s + S.riseEnd] = Number.POSITIVE_INFINITY;
    src[s + S.slot] = slot;
    src[s + S.seen] = born;
    const x = data[at + ProjectileFloat.position] as number;
    const z = data[at + ProjectileFloat.position + 2] as number;
    src[s + S.x] = x;
    src[s + S.y] = Math.max(heightAt(this.heightmap, x, z), 0);
    src[s + S.z] = z;
    src[s + S.scale] = 1;
  }

  // A rising launch whose projectile has a newer keyframe has turned then; one
  // whose projectile is gone (or not yet there, in an earlier dump) rose until
  // it was last seen.
  private followTurns(projectiles: ProjectileInstances, now: number): void {
    for (let i = 0; i < BLAST_CAPACITY; i++) {
      const s = i * SOURCE_FLOATS;
      if (
        this.sources[s + S.kind] !== LAUNCH ||
        this.sources[s + S.riseEnd] !== Number.POSITIVE_INFINITY
      )
        continue;
      const at = (this.sources[s + S.slot] as number) * PROJECTILE_FLOATS;
      const born = projectiles.data[at + ProjectileFloat.born];
      const frame = projectiles.data[at + ProjectileFloat.frame] as number;
      const live = ((projectiles.words[at + ProjectileFloat.kindWeapon] as number) & 0xffff) !== 0;
      if (!live || born !== this.sources[s + S.frame])
        this.sources[s + S.riseEnd] = (this.sources[s + S.seen] as number) + 1;
      else if (frame !== this.sources[s + S.key]) this.sources[s + S.riseEnd] = frame;
      else this.sources[s + S.seen] = Math.max(this.sources[s + S.seen] as number, now);
    }
  }

  /** The particles alive at simulation time `time` that `sight` shows. */
  build(time: number, sight: ShownSight): void {
    this.clear();
    this.builds++;
    if (!Number.isFinite(time)) return;
    for (let i = 0; i < SOURCE_CAPACITY; i++) {
      const s = i * SOURCE_FLOATS;
      const kind = this.sources[s + S.kind];
      if (kind === BLAST) this.buildBlast(s, time, sight);
      else if (kind === LAUNCH && this.full) this.buildLaunch(s, time, sight);
    }
  }

  private buildBlast(s: number, time: number, sight: ShownSight): void {
    const styled = this.styledLook(s);
    const look = styled ?? BLAST_LOOKS[this.sources[s + S.look] as number];
    const age = time - (this.sources[s + S.frame] as number);
    if (!look || age < 0 || age > look.span) return;
    const x = this.sources[s + S.x] as number;
    const z = this.sources[s + S.z] as number;
    const shown = sight.sees(x, z) || sight.owns(this.sources[s + S.team] as number);
    if (!shown && this.sources[s + S.forAll] === 0) return;
    this.setEmitter(s, x, this.sources[s + S.y] as number, z, UP);
    if (styled) this.styleEmitter(s, styled);
    this.emitAll(look.systems, 0, 0, age, shown);
  }

  // The style's look for a blast it has one for, while ordinary explosions are tried out.
  private styledLook(s: number): BlastLook | null {
    if (!this.ordinary) return null;
    const cause = this.causeOf(s);
    return cause && BLAST_STYLES[this.style][cause];
  }

  private causeOf(s: number): BlastCause | null {
    const index = this.sources[s + S.look] as number;
    if (index >= BlastLookIndex.ordinary)
      return BLAST_CAUSES[index - BlastLookIndex.ordinary] ?? null;
    if (index !== BlastLookIndex.fusion) return null;
    const def = this.looks[this.sources[s + S.weapon] as number];
    return def && isDeath(def) ? "largeDeath" : "large";
  }

  private styleEmitter(s: number, look: BlastLook): void {
    this.emitter.scale = lookScale(look, this.sources[s + S.radius] as number);
    this.emitter.tint = this.tints[this.sources[s + S.weapon] as number] ?? WHITE;
  }

  private buildLaunch(s: number, time: number, sight: ShownSight): void {
    const look = LAUNCH_LOOKS[this.sources[s + S.look] as number];
    if (!look) return;
    const first = this.sources[s + S.frame] as number;
    const end = Math.min(Math.floor(time), (this.sources[s + S.riseEnd] as number) - 1);
    const span = Math.max(look.dustSpan, look.fireSpan, look.puffSpan);
    for (let f = Math.max(first, Math.ceil(time - span)); f <= end; f++)
      this.buildLaunchFrame(s, look, f, time - f, sight);
  }

  // What a launch emitted at frame f, `age` frames ago.
  private buildLaunchFrame(
    s: number,
    look: LaunchLook,
    f: number,
    age: number,
    sight: ShownSight,
  ): void {
    this.rocketAt(s, f);
    const p = this.point;
    if (!sight.sees(p[0] as number, p[2] as number)) return;
    const ground = this.sources[s + S.y] as number;
    const height = (p[1] as number) - ground;
    this.setEmitter(s, p[0] as number, ground + look.ground, p[2] as number, UP);
    if (age <= look.dustSpan && emitsAt(look.dust, height, f))
      this.emitAll(look.dust.systems, 0, f, age);
    if (age <= look.fireSpan && emitsAt(look.fire, height, f))
      this.emitAll(look.fire.systems, 8, f, age);
    const speed = Math.hypot(p[3] as number, p[4] as number, p[5] as number);
    if (age > look.puffSpan || speed <= 0 || (p[4] as number) < VERTICAL * speed) return;
    this.setEmitter(s, p[0] as number, p[1] as number, p[2] as number, UP);
    for (let c = 0; c < 3; c++) this.emitter.dir[c] = (p[3 + c] as number) / speed;
    this.emitAll(look.puffs, 16, f, age);
  }

  // The rocket's place and motion at frame f (the launch keyframe's motion rule) into `point`.
  private rocketAt(s: number, f: number): void {
    const key = s + S.key;
    const k = f - (this.sources[key] as number);
    projectileMotion(this.sources, key, LAUNCH_KEY_LAYOUT, k, this.point, true);
  }

  private setEmitter(
    s: number,
    x: number,
    y: number,
    z: number,
    dir: readonly [number, number, number],
  ): void {
    const e = this.emitter;
    e.x = x;
    e.y = y;
    e.z = z;
    e.dir[0] = dir[0];
    e.dir[1] = dir[1];
    e.dir[2] = dir[2];
    e.scale = this.sources[s + S.scale] as number;
    e.seed = this.sources[s + S.seed] as number;
  }

  // The particles of `systems` (numbered from `first`) emitted at frame f, `age` frames ago.
  // Not `inSight`: only those all players see.
  private emitAll(
    systems: readonly Ready<ParticleSystem>[],
    first: number,
    f: number,
    age: number,
    inSight = true,
  ): void {
    for (let k = 0; k < systems.length; k++) {
      const system = systems[k] as Ready<ParticleSystem>;
      if (inSight || !system.onlyInSight) this.emit(system, first + k, f, age);
    }
  }

  // The particles of system number k emitted at frame f, `age` frames ago.
  private emit(system: Ready<ParticleSystem>, k: number, f: number, age: number): void {
    this.emitter.age = age;
    if ((system.smoke || system.extra) && !this.full) return;
    for (let j = 0; j < system.count; j++) {
      const seed = particleSeed(this.emitter.seed + f * 977 + k * 104729 + j * 31);
      if (system.ground) {
        if (this.groundCount >= GROUND_CAPACITY) return;
        this.emitOnGround(system, seed);
      } else {
        if (this.count >= PARTICLE_CAPACITY) return;
        const at = this.count * PARTICLE_FLOATS;
        if (placeParticle(system, this.emitter, seed, this.data, at)) this.count++;
      }
    }
  }

  private emitOnGround(system: Ready<ParticleSystem>, seed: number): void {
    const { ground, smallGround } = this;
    const at = ground.count * PARTICLE_FLOATS;
    if (!placeParticle(system, this.emitter, seed, ground.data, at)) return;
    ground.count++;
    if ((ground.data[at + ParticleFloat.size] as number) <= SMALL_ON_GROUND)
      smallGround.takeLast(ground);
  }

  // The next of the blasts and launches: its first float.
  private nextSource(kind: number, look: number, frame: number, seed: number): number {
    return this.writeSource(this.blasts++ % BLAST_CAPACITY, kind, look, frame, seed);
  }

  // The next of the landings and torpedoes' explosions: its first float.
  private nextSmall(look: number, frame: number, seed: number): number {
    const at = BLAST_CAPACITY + (this.small++ % SMALL_CAPACITY);
    return this.writeSource(at, BLAST, look, frame, seed);
  }

  // The next of the ordinary explosions: its first float.
  private nextOrdinary(look: number, frame: number, seed: number): number {
    const at = BLAST_CAPACITY + SMALL_CAPACITY + (this.ordinaries++ % ORDINARY_CAPACITY);
    return this.writeSource(at, BLAST, look, frame, seed);
  }

  // Source `i` with its kind, look, frame and seed written: its first float.
  private writeSource(i: number, kind: number, look: number, frame: number, seed: number): number {
    const s = i * SOURCE_FLOATS;
    this.sources[s + S.kind] = kind;
    this.sources[s + S.look] = look;
    this.sources[s + S.frame] = frame;
    this.sources[s + S.seed] = seed & 0xffffff; // exact as a float
    return s;
  }
}

const WHITE = new Float32Array([1, 1, 1]);

// The colour of what a weapon of `colour` leaves: its own at full brightness, partly white.
function tintOf(colour: readonly number[]): Float32Array {
  const most = Math.max(...colour);
  return most > 0 ? Float32Array.from(colour, (c) => 0.4 + (0.6 * c) / most) : WHITE;
}

// Whether the projectile made at frame `born` is still in `slot`.
function holds({ words }: ProjectileCopy, slot: number, born: number): boolean {
  const at = slot * PROJECTILE_RECORD_WORDS;
  const live = ((words[at + ProjectileWord.flags] as number) & ProjectileFlags.Live) !== 0;
  return live && ((words[at + ProjectileWord.createdFrame] as number) | 0) === born;
}
