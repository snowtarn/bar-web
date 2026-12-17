// Large explosions and launch clouds, as BAR's particle effects (CEGs) draw
// them: each frame the particles alive at the time drawn are worked out on
// the CPU from their sources (particle-systems.ts) into one array of
// camera-facing or flat quads, the same for both backends.
//
// Sources: a blast for each explosion whose look is one (blast-looks.ts),
// taken from the events as they are read; a launch for each nuclear missile
// seen in its vertical rise (launch-looks.ts), whose ground clouds and puffs
// follow from its launch keyframe (the rise is one keyframe: the engine adds
// the rocket's acceleration before every move, as the interface's motion rule
// does) until its next keyframe, the turn. Sources are kept in a ring of
// SOURCE_CAPACITY and dropped when their last particle is gone; a restart
// (time did not follow on) empties it. Thinned (the low preset), a blast is
// its first ground flash and its fire: no smoke, dust, flares or launch clouds.
// Nothing is allocated per frame.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { EVENT_RECORD_WORDS, EventType, EventWord } from "../reader/layout.ts";
import { type KeyframeLayout, projectileMotion } from "../reader/projectile-motion.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { heightAt } from "../terrain/heights.ts";
import { BLAST_LOOKS, blastLook } from "./blast-looks.ts";
import { emitsAt, LAUNCH_LOOKS, type LaunchLook, launchLook } from "./launch-looks.ts";
import {
  type Emitter,
  PARTICLE_FLOATS,
  type ParticleSystem,
  placeParticle,
  UP,
} from "./particle-systems.ts";
import { hash } from "./random-hash.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";

/** Blasts and launches kept at once. */
export const SOURCE_CAPACITY = 256;
/** Particles drawn at most (the oldest sources' last). */
export const PARTICLE_CAPACITY = 16384;
/** A particle on the ground is drawn as this many cells a side, following the terrain. */
export const GROUND_CELLS = 8;
/** Particles on the ground (ground flashes, shock waves) drawn at most. */
export const GROUND_CAPACITY = 1024;

/** Floats per source: kind, look, frame, seed, place (3), scale, then a launch's keyframe. */
const SOURCE_FLOATS = 21;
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
} as const;
/** Where a launch's keyframe (from S.key on) holds its vectors. */
const LAUNCH_KEY_LAYOUT: KeyframeLayout = { position: 1, velocity: 4, acceleration: 7 };

const BLAST = 1;
const LAUNCH = 2;

/** A rocket's launch keyframe is at most this many frames after it was made (the engine's: 3). */
const LAUNCH_KEYFRAME = 15;

/** A launch's puffs stop when its motion leans more than this from the vertical (cosine). */
const VERTICAL = 0.9;

export class CloudInstances implements Growable {
  /** The particles to draw (particle-systems.ts PARTICLE_FLOATS each). */
  readonly data = new Float32Array(PARTICLE_CAPACITY * PARTICLE_FLOATS);
  count = 0;
  /** The particles on the ground, drawn following the terrain. */
  readonly ground = new Float32Array(GROUND_CAPACITY * PARTICLE_FLOATS);
  groundCount = 0;
  /** Builds so far (a backend uploads when this changes). */
  builds = 0;
  /** Smoke, dust and launch clouds are drawn (off: thinned). */
  full = true;

  private readonly sources = new Float32Array(SOURCE_CAPACITY * SOURCE_FLOATS);
  private sourcesWritten = 0;
  private launchOf = new Int8Array(0);
  private looks: (WeaponDefInfo | undefined)[] = [];
  // By projectile slot: the frame its projectile was made (a launch is taken once).
  private bornOf: Float32Array;
  private readonly emitter: Emitter & { dir: [number, number, number] } = {
    x: 0,
    y: 0,
    z: 0,
    dir: [0, 1, 0],
    scale: 1,
    seed: 0,
  };
  private readonly point = new Float32Array(6);
  private readonly heightmap: Heightmap;

  constructor(heightmap: Heightmap, slots = MIN_SLOTS) {
    this.heightmap = heightmap;
    this.bornOf = new Float32Array(slots).fill(Number.NaN);
  }

  setWeapons(defs: readonly WeaponDefInfo[]): void {
    this.looks = [...defs];
    this.launchOf = Int8Array.from(defs, launchLook);
  }

  /** Makes room for `slots` projectile slots. */
  reserve(slots: number): void {
    this.bornOf = grown(this.bornOf, slots, 1, Number.NaN);
  }

  /** Whether an explosion of `weapon` with damage radius `radius` at height `y` is drawn here. */
  isBlast(weapon: number, radius: number, y: number): boolean {
    return blastLook(this.looks[weapon], radius, y) >= 0;
  }

  /** Time did not follow on: the sources go. */
  restart(): void {
    this.sourcesWritten = 0;
    this.bornOf.fill(Number.NaN);
    this.count = 0;
    this.groundCount = 0;
    this.builds++;
  }

  /** Takes the blasts among the latest read's events of `epoch`. */
  takeEvents(copy: EventCopy, epoch: number): void {
    for (let i = 0; i < copy.count; i++) {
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
    const look = blastLook(this.looks[weapon], radius, y);
    if (look < 0) return;
    const frame = (copy.words[at + EventWord.frame] as number) | 0;
    const x = copy.floats[at + EventWord.position] as number;
    const z = copy.floats[at + EventWord.position + 2] as number;
    if (this.hasBlast(frame, x, z)) return; // published again, or read again from another dump
    const s = this.nextSource(
      BLAST,
      look,
      frame,
      hash(frame * 7919 + Math.round(x) * 31 + Math.round(z)),
    );
    this.sources[s + S.x] = x;
    this.sources[s + S.y] = y;
    this.sources[s + S.z] = z;
    this.sources[s + S.scale] = radius / (BLAST_LOOKS[look] as { radius: number }).radius;
  }

  private hasBlast(frame: number, x: number, z: number): boolean {
    const src = this.sources;
    for (let s = 0; s < this.liveSources() * SOURCE_FLOATS; s += SOURCE_FLOATS)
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
    for (let i = 0; i < this.liveSources(); i++) {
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

  /** The particles alive at simulation time `time`. */
  build(time: number): void {
    this.count = 0;
    this.groundCount = 0;
    this.builds++;
    if (!Number.isFinite(time)) return;
    for (let i = 0; i < this.liveSources(); i++) {
      const s = i * SOURCE_FLOATS;
      if (this.sources[s + S.kind] === BLAST) this.buildBlast(s, time);
      else if (this.full) this.buildLaunch(s, time);
    }
  }

  private liveSources(): number {
    return Math.min(this.sourcesWritten, SOURCE_CAPACITY);
  }

  private buildBlast(s: number, time: number): void {
    const look = BLAST_LOOKS[this.sources[s + S.look] as number];
    const age = time - (this.sources[s + S.frame] as number);
    if (!look || age < 0 || age > look.span) return;
    this.setEmitter(
      s,
      this.sources[s + S.x] as number,
      this.sources[s + S.y] as number,
      this.sources[s + S.z] as number,
      UP,
    );
    this.emitAll(look.systems, 0, 0, age);
  }

  private buildLaunch(s: number, time: number): void {
    const look = LAUNCH_LOOKS[this.sources[s + S.look] as number];
    if (!look) return;
    const first = this.sources[s + S.frame] as number;
    const end = Math.min(Math.floor(time), (this.sources[s + S.riseEnd] as number) - 1);
    const span = Math.max(look.dustSpan, look.fireSpan, look.puffSpan);
    for (let f = Math.max(first, Math.ceil(time - span)); f <= end; f++)
      this.buildLaunchFrame(s, look, f, time - f);
  }

  // What a launch emitted at frame f, `age` frames ago.
  private buildLaunchFrame(s: number, look: LaunchLook, f: number, age: number): void {
    this.rocketAt(s, f);
    const p = this.point;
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
  private emitAll(systems: readonly ParticleSystem[], first: number, f: number, age: number): void {
    for (let k = 0; k < systems.length; k++)
      this.emit(systems[k] as ParticleSystem, first + k, f, age);
  }

  // The particles of system number k emitted at frame f, `age` frames ago.
  private emit(system: ParticleSystem, k: number, f: number, age: number): void {
    if ((system.smoke || system.extra) && !this.full) return;
    for (let j = 0; j < system.count; j++) {
      const seed = hash(this.emitter.seed + f * 977 + k * 104729 + j * 31);
      if (system.ground) {
        if (this.groundCount >= GROUND_CAPACITY) return;
        const at = this.groundCount * PARTICLE_FLOATS;
        if (placeParticle(system, this.emitter, seed, age, this.ground, at)) this.groundCount++;
      } else {
        if (this.count >= PARTICLE_CAPACITY) return;
        const at = this.count * PARTICLE_FLOATS;
        if (placeParticle(system, this.emitter, seed, age, this.data, at)) this.count++;
      }
    }
  }

  // The next source in the ring: its first float, with kind, look, frame and seed written.
  private nextSource(kind: number, look: number, frame: number, seed: number): number {
    const s = (this.sourcesWritten % SOURCE_CAPACITY) * SOURCE_FLOATS;
    this.sourcesWritten++;
    this.sources[s + S.kind] = kind;
    this.sources[s + S.look] = look;
    this.sources[s + S.frame] = frame;
    this.sources[s + S.seed] = seed & 0xffffff; // exact as a float
    return s;
  }
}
