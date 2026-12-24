// Projectiles and effects in the renderer's own instance layout,
// decoded on the CPU from the interface's records (shot-copies.ts), so that no
// shader knows the interface's words. The projectiles' arrays grow with the
// table's slots in use (growth.ts); a read decodes only the projectile slots
// that changed and the new events.

import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  PROJECTILE_RECORD_WORDS,
  ProjectileFlags,
  ProjectileWord,
} from "../reader/layout.ts";
import type { EventCopy, ProjectileCopy } from "../reader/shot-copies.ts";
import { isLaserBeam } from "./beams.ts";

export const EFFECT_CAPACITY = 8192; // effects kept on the GPU (the latest events)

export interface ShotStats {
  slotsDrawn: number; // projectile slots in the latest draw
  live: number; // projectiles live in the latest copy
  eventsLastFrame: number; // events in the latest read
  eventsMax: number; // the most events in one read so far
  liveMax: number;
  eventsLost: number;
}

/**
 * Floats per projectile instance (webgpu's shaders/projectile.wgsl `struct Projectile`): position
 * (3), the keyframe's frame, velocity (3), the frame it was made, acceleration
 * (3), and a word: kind (bits 0-15, 0: not drawn) and weapon (16-31).
 */
export const PROJECTILE_FLOATS = 12;
export const ProjectileFloat = {
  position: 0,
  frame: 3,
  velocity: 4,
  born: 7,
  acceleration: 8,
  kindWeapon: 11,
} as const;

/**
 * Floats per effect instance (webgpu's shaders/effect.wgsl `struct Effect`): position (3), the
 * event's frame, the end point (3, beams), radius, then words type, kind,
 * weapon, and the duration in frames (a float).
 */
export const EFFECT_FLOATS = 12;
export const EffectFloat = {
  position: 0,
  frame: 3,
  end: 4,
  radius: 7,
  type: 8,
  kind: 9,
  weapon: 10,
  duration: 11,
} as const;

/** Which events of the latest read are splashes, and so no explosions (splashes.ts). */
export interface Splashed {
  took(event: number): boolean;
}

/** Which explosions another pass draws (clouds.ts: the large ones). */
export interface Blasts {
  isBlast(weapon: number, radius: number, y: number): boolean;
}

/** The projectile table as instances, slot by slot. */
export class ProjectileInstances implements Growable {
  data: Float32Array;
  words: Uint32Array;
  /** By slot: the projectile's team (its model's team colour). */
  team: Uint8Array;
  /** Slots drawn: the table's slots in use. */
  slots = 0;
  /** The slots decoded by the latest read: [firstChanged, endChanged) (empty: equal). */
  firstChanged = 0;
  endChanged = 0;
  /** Live projectiles in the latest read. */
  live = 0;
  /** Reads decoded so far (a backend uploads when this changes). */
  reads = 0;

  constructor(slots = MIN_SLOTS) {
    this.data = new Float32Array(slots * PROJECTILE_FLOATS);
    this.words = new Uint32Array(this.data.buffer);
    this.team = new Uint8Array(slots);
  }

  /** Makes room for `slots` projectile slots; the slots decoded are kept. */
  reserve(slots: number): void {
    this.data = grown(this.data, slots, PROJECTILE_FLOATS);
    if (this.words.buffer !== this.data.buffer) this.words = new Uint32Array(this.data.buffer);
    this.team = grown(this.team, slots);
  }

  /** Time did not follow on: none is drawn until the next read. */
  restart(): void {
    this.slots = 0;
  }

  /** Decodes the slots that changed in the latest read of `copy`. */
  decode(copy: ProjectileCopy): void {
    let low = Number.POSITIVE_INFINITY;
    let high = -1;
    for (let i = 0; i < copy.changedCount; i++) {
      const slot = copy.changed[i] as number;
      this.decodeSlot(copy, slot);
      if (slot < low) low = slot;
      if (slot > high) high = slot;
    }
    this.firstChanged = high < 0 ? 0 : low;
    this.endChanged = high < 0 ? 0 : high + 1;
    this.slots = copy.slotsInUse;
    this.live = liveCount(copy);
    this.reads++;
  }

  private decodeSlot(copy: ProjectileCopy, slot: number): void {
    const from = slot * PROJECTILE_RECORD_WORDS;
    const to = slot * PROJECTILE_FLOATS;
    const { words, floats } = copy;
    const packed = words[from + ProjectileWord.kindTeamWeapon] as number;
    const live = ((words[from + ProjectileWord.flags] as number) & ProjectileFlags.Live) !== 0;
    const kind = live ? packed & 0xff : 0;
    const out = this.data;
    out[to + ProjectileFloat.frame] = (words[from + ProjectileWord.frame] as number) | 0;
    out[to + ProjectileFloat.born] = (words[from + ProjectileWord.createdFrame] as number) | 0;
    for (let k = 0; k < 3; k++) {
      out[to + ProjectileFloat.position + k] = floats[from + ProjectileWord.position + k] as number;
      out[to + ProjectileFloat.velocity + k] = floats[from + ProjectileWord.velocity + k] as number;
      out[to + ProjectileFloat.acceleration + k] = floats[
        from + ProjectileWord.acceleration + k
      ] as number;
    }
    this.words[to + ProjectileFloat.kindWeapon] = (kind | (packed & 0xffff0000)) >>> 0;
    this.team[slot] = (packed >>> 8) & 0xff;
  }
}

/**
 * The effects drawn, as instances: a ring of `capacity` effects decoded from
 * the events as they are read (the oldest overwritten first). A backend keeps
 * a copy on the GPU, writes what each read changed (`runs`) and draws the
 * last `drawn`. Only the events of the epoch drawn are taken, and a
 * restart (time did not follow on) empties the ring, so that an event the
 * source publishes again after a seek is not drawn twice.
 */
export class EffectInstances {
  readonly data: Float32Array;
  readonly words: Uint32Array;
  readonly capacity: number;
  /** Effects put into the ring since it was last emptied. */
  written = 0;
  /** Events the latest read took. */
  count = 0;
  /** Events overwritten before the reader got to them (EventCopy.lost). */
  lost = 0;
  /** Reads decoded so far (a backend uploads when this changes). */
  reads = 0;
  /** Where the latest read wrote: runCount runs of (event taken, ring index, length). */
  readonly runs = new Int32Array(6);
  runCount = 0;
  /**
   * Explosions drawn as blasts elsewhere (clouds.ts): kept in the ring as type
   * None, not drawn, as the laser beams are (beams.ts).
   */
  blasts: Blasts | null = null;
  /** Explosions drawn as splashes (splashes.ts): kept as type None too. */
  splashes: Splashed | null = null;

  constructor(capacity: number) {
    this.capacity = Math.max(1, capacity);
    this.data = new Float32Array(this.capacity * EFFECT_FLOATS);
    this.words = new Uint32Array(this.data.buffer);
  }

  /** The effects to draw: the ring's first `drawn` (all of it once it is full). */
  get drawn(): number {
    return Math.min(this.written, this.capacity);
  }

  /** Takes the latest read's events of `epoch` into the ring, after the ones there. */
  decode(copy: EventCopy, epoch: number): void {
    const start = this.written;
    let taken = 0;
    for (let i = 0; i < copy.count; i++) {
      if (copy.words[i * EVENT_RECORD_WORDS + EventWord.epoch] !== epoch) continue;
      this.decodeEvent(copy, i, (start + taken) % this.capacity);
      taken++;
    }
    this.runCount = ringRuns(start, taken, this.capacity, this.runs);
    this.written += taken;
    this.count = taken;
    this.lost = copy.lost;
    this.reads++;
  }

  /** Time did not follow on: the effects drawn so far go. */
  restart(): void {
    this.written = 0;
  }

  private decodeEvent(copy: EventCopy, i: number, slot: number): void {
    const from = i * EVENT_RECORD_WORDS;
    const to = slot * EFFECT_FLOATS;
    const { words, floats } = copy;
    const packed = words[from + EventWord.typeKindWeapon] as number;
    const out = this.data;
    out[to + EffectFloat.frame] = (words[from + EventWord.frame] as number) | 0;
    for (let k = 0; k < 3; k++) {
      out[to + EffectFloat.position + k] = floats[from + EventWord.position + k] as number;
      out[to + EffectFloat.end + k] = floats[from + EventWord.vector + k] as number;
    }
    const type = packed & 0xff;
    const radius = floats[from + EventWord.radius] as number;
    out[to + EffectFloat.radius] = radius;
    const y = floats[from + EventWord.position + 1] as number;
    const splash = this.splashes?.took(i) ?? false;
    const blast = type === EventType.Explosion && this.blasts?.isBlast(packed >>> 16, radius, y);
    const kind = (packed >>> 8) & 0xff;
    this.words[to + EffectFloat.type] =
      blast || splash || isLaserBeam(type, kind) ? EventType.None : type;
    this.words[to + EffectFloat.kind] = kind;
    this.words[to + EffectFloat.weapon] = packed >>> 16;
    out[to + EffectFloat.duration] = (words[from + EventWord.teamFlagsDuration] as number) >>> 16;
  }
}

// How long an effect shows, in frames (webgpu's shaders/effect.wgsl `lifetime`, which draws it).
export function effectLifetime(type: number, radius: number, duration: number): number {
  if (type === EventType.Explosion) return Math.min(30, Math.max(8, 8 + radius / 12));
  if (type === EventType.Beam) return duration + 3;
  return 3;
}

/**
 * (checks) The explosions, shots fired and beams in the ring that show at
 * simulation time `time`, and how many of them show twice (the same type,
 * frame, place, end, size and weapon). Feature events, which the effect pass
 * also takes, are left out: many share a frame and place.
 */
export function effectCensus(
  effects: EffectInstances,
  time: number,
): { live: number; twice: number } {
  const seen = new Set<string>();
  let live = 0;
  let twice = 0;
  for (let i = 0; i < effects.drawn; i++) {
    const at = i * EFFECT_FLOATS;
    const type = effects.words[at + EffectFloat.type] as number;
    if (type < EventType.Explosion || type > EventType.Beam) continue;
    const e = effects.data.subarray(at, at + EFFECT_FLOATS);
    const age = time - (e[EffectFloat.frame] as number);
    const life = effectLifetime(
      type,
      e[EffectFloat.radius] as number,
      e[EffectFloat.duration] as number,
    );
    if (age < 0 || age > life) continue;
    live++;
    const key = `${type} ${effects.words[at + EffectFloat.weapon]} ${[...e.subarray(0, 8)].join(" ")}`;
    if (seen.has(key)) twice++;
    seen.add(key);
  }
  return { live, twice };
}

// Live projectiles in a copy (slots below slotsInUse with the live flag).
export function liveCount(copy: ProjectileCopy): number {
  let live = 0;
  for (let slot = 0; slot < copy.slotsInUse; slot++) {
    const flags = copy.words[slot * PROJECTILE_RECORD_WORDS + ProjectileWord.flags] as number;
    live += flags & ProjectileFlags.Live;
  }
  return live;
}

// Where events [0, count) of a read go in a ring of `capacity` effects whose
// count so far is `written`: one or two runs of (event index, effect index, length).
export function ringRuns(
  written: number,
  count: number,
  capacity: number,
  out: Int32Array,
): number {
  const n = Math.min(count, capacity);
  const skip = count - n; // older events of the read that the ring would overwrite at once
  const start = (written + skip) % capacity;
  const first = Math.min(n, capacity - start);
  out[0] = skip;
  out[1] = start;
  out[2] = first;
  if (first === n) return 1;
  out[3] = skip + first;
  out[4] = 0;
  out[5] = n - first;
  return 2;
}
