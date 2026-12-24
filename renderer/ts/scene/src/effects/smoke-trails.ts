// Smoke trails and bubbles, as the engine leaves them behind missiles,
// starburst rockets and torpedoes. The interface carries only where each
// projectile is (a keyframe of its motion), so the trail is made here as the
// time drawn passes each simulation frame: for every projectile whose weapon
// leaves a trail (weapon-looks.ts), a piece of smoke from where it was a
// frame before to where it is (the engine's CSmokeTrailProjectile, a frame
// long), or under water a piece of its wake and a bubble or none (CTorpedoProjectile's
// bubbles, about two in three frames). Pieces outlive their projectile and fade by
// their own age in the shader, as the engine's do.
//
// The pieces go into a ring of `capacity` (the oldest, most faded, are
// overwritten first); a backend keeps a copy on the GPU and writes what each
// update changed (`runs`), as for the effects. A projectile first seen with
// no trail yet (after a seek, or in a dump) gets the part of its trail its
// keyframe describes: from its keyframe's frame on (its path before a
// correction is not known), at most the trail's lifetime back. A restart
// (time did not follow on) empties the ring. Nothing is allocated per update.

import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { projectileMotion } from "../reader/projectile-motion.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { hash, unit } from "./random-hash.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";
import type { WeaponTable } from "./weapon-effects.ts";
import { BUBBLE_TIME, Trail, weaponLook } from "./weapon-looks.ts";

/** Pieces of trail kept on the GPU. */
export const TRAIL_CAPACITY = 16384;
/** With wakes only, whose pieces last 6 frames: enough for 170 torpedoes, and no more to draw. */
const WAKE_CAPACITY = 1024;

/**
 * Floats per piece (webgpu's shaders/trail.wgsl `struct Piece`): from (3), the frame it was
 * made at, to (3), a word: flags (bits 0-15) and weapon (16-31). A bubble's
 * `to` holds its lifetime in frames, its size and its opacity.
 */
export const TRAIL_FLOATS = 8;
export const TrailFloat = { from: 0, frame: 3, to: 4, word: 7 } as const;

/** Flags of a piece's word. */
export const TrailFlag = {
  first: 1, // the first piece behind the launcher: its old end fades in
  bubble: 2,
  wake: 4, // a frame of a torpedo's wake; its slot's lowest six bits are at WAKE_SLOT
} as const;

const WAKE_SLOT = 8;

/** A torpedo leaves bubbles below this height (the engine's -2). */
export const BUBBLE_DEPTH = -2;

const NONE = -2147483648;

export class TrailInstances implements Growable {
  readonly data: Float32Array;
  readonly words: Uint32Array;
  readonly capacity: number;
  /** Pieces put into the ring since it was last emptied. */
  written = 0;
  /** Updates that wrote pieces (a backend uploads when this changes). */
  reads = 0;
  /** Where the latest update wrote: runCount runs of (ring index, length). */
  readonly runs = new Int32Array(4);
  runCount = 0;

  // By weapon: what it leaves and for how long (frames).
  private trailOf = new Uint8Array(0);
  private lifeOf = new Float32Array(0);
  private wakeOf: boolean[] = [];
  // By projectile slot: the frame of its last point (NONE: none yet), the
  // frame it was made (a new projectile in the slot starts afresh), the point.
  private lastFrame: Int32Array;
  private bornOf: Float32Array;
  private last: Float32Array;
  private readonly point = new Float32Array(3);
  private writtenBefore = 0;
  private wakesOnly = false;

  constructor(capacity = TRAIL_CAPACITY, slots = MIN_SLOTS) {
    this.capacity = Math.max(1, capacity);
    this.data = new Float32Array(this.capacity * TRAIL_FLOATS);
    this.words = new Uint32Array(this.data.buffer);
    this.lastFrame = new Int32Array(slots).fill(NONE);
    this.bornOf = new Float32Array(slots);
    this.last = new Float32Array(slots * 3);
  }

  /** The pieces to draw: the ring's first `drawn` (all of it once it is full). */
  get drawn(): number {
    return Math.min(this.written, this.room);
  }

  /** The part of the ring in use. */
  private get room(): number {
    return this.wakesOnly ? Math.min(WAKE_CAPACITY, this.capacity) : this.capacity;
  }

  /** Whether torpedoes' wakes alone are laid (the low preset), without smoke and bubbles. */
  setWakesOnly(on: boolean): void {
    if (on === this.wakesOnly) return;
    this.wakesOnly = on;
    this.restart();
  }

  setWeapons(defs: readonly WeaponDefInfo[], table?: WeaponTable): void {
    this.trailOf = new Uint8Array(defs.length);
    this.lifeOf = new Float32Array(defs.length);
    this.wakeOf = [];
    defs.forEach((def, id) => {
      const look = weaponLook(def, table);
      this.wakeOf[id] = look.trail === Trail.bubbles && look.flameWidth > 0;
      this.trailOf[id] = look.trail;
      this.lifeOf[id] = look.trail === Trail.bubbles ? BUBBLE_TIME : look.smokeTime;
    });
  }

  /** Makes room for `slots` projectile slots. */
  reserve(slots: number): void {
    this.lastFrame = grown(this.lastFrame, slots, 1, NONE);
    this.bornOf = grown(this.bornOf, slots);
    this.last = grown(this.last, slots, 3);
  }

  /** Time did not follow on: the trails go, and every projectile starts afresh. */
  restart(): void {
    this.written = 0;
    this.writtenBefore = 0;
    this.runCount = 0;
    this.lastFrame.fill(NONE);
    this.reads++;
  }

  /** Lays the trails of `projectiles` up to simulation time `time`. */
  update(projectiles: ProjectileInstances, time: number): void {
    if (!Number.isFinite(time)) return;
    this.writtenBefore = this.written;
    const target = Math.floor(time);
    const slots = Math.min(projectiles.slots, this.lastFrame.length);
    for (let slot = 0; slot < slots; slot++) this.follow(projectiles, slot, target);
    if (this.written === this.writtenBefore) return;
    this.runCount = changedRuns(this.writtenBefore, this.written, this.room, this.runs);
    this.reads++;
  }

  private follow(projectiles: ProjectileInstances, slot: number, target: number): void {
    const at = slot * PROJECTILE_FLOATS;
    const word = projectiles.words[at + ProjectileFloat.kindWeapon] as number;
    const weapon = word >>> 16;
    const trail = (word & 0xffff) === 0 ? Trail.none : this.trailAt(weapon);
    if (trail === Trail.none) {
      this.lastFrame[slot] = NONE;
      return;
    }
    const born = projectiles.data[at + ProjectileFloat.born] as number;
    if (this.bornOf[slot] !== born) {
      this.bornOf[slot] = born;
      this.lastFrame[slot] = NONE;
    }
    const life = this.lifeOf[weapon] as number;
    let from = this.lastFrame[slot] as number;
    let first = false;
    if (from === NONE || target - from > life) {
      const keyframe = projectiles.data[at + ProjectileFloat.frame] as number;
      from = Math.max(born, keyframe, target - Math.ceil(life));
      if (from > target) return;
      first = from === born;
      this.place(projectiles.data, at, from, slot);
    }
    for (let f = from + 1; f <= target; f++) {
      this.place(projectiles.data, at, f, -1);
      if (trail === Trail.smoke) this.addSmoke(slot, f, weapon, first && f === from + 1);
      else this.addFroth(slot, f, weapon, born);
      this.keep(slot);
    }
    this.lastFrame[slot] = Math.max(from, target);
  }

  private trailAt(weapon: number): Trail {
    if (weapon >= this.trailOf.length || (this.wakesOnly && !this.wakeOf[weapon]))
      return Trail.none;
    return this.trailOf[weapon] as number as Trail;
  }

  // The motion rule at whole frame f into `point` (and into the slot's last point when slot >= 0).
  private place(data: Float32Array, at: number, f: number, slot: number): void {
    const k = f - (data[at + ProjectileFloat.frame] as number);
    projectileMotion(data, at, ProjectileFloat, k, this.point, false);
    if (slot >= 0) this.keep(slot);
  }

  private keep(slot: number): void {
    this.last.set(this.point, slot * 3);
  }

  private addSmoke(slot: number, frame: number, weapon: number, first: boolean): void {
    this.addPiece(slot, frame, weapon, first ? TrailFlag.first : 0);
  }

  // Under water a torpedo leaves its wake, a piece a frame, and bubbles.
  private addFroth(slot: number, frame: number, weapon: number, born: number): void {
    if (this.wakeOf[weapon] && (this.point[1] as number) <= 0)
      this.addPiece(slot, frame, weapon, TrailFlag.wake | ((slot & 63) << WAKE_SLOT));
    if (!this.wakesOnly) this.addBubble(slot, frame, weapon, born);
  }

  // A piece from the slot's last point to this one.
  private addPiece(slot: number, frame: number, weapon: number, flags: number): void {
    const to = this.next(frame, weapon, flags);
    for (let c = 0; c < 3; c++) {
      this.data[to + TrailFloat.from + c] = this.last[slot * 3 + c] as number;
      this.data[to + TrailFloat.to + c] = this.point[c] as number;
    }
  }

  // The engine's bubbles: one about every one and a half frames under water,
  // within an elmo of the torpedo, lasting 40 to 70 frames, 1 to 3 elmos
  // across, of opacity 0.3 to 0.6 (its random numbers; here a hash of the
  // projectile and the frame, so that a picture is the same each time).
  private addBubble(slot: number, frame: number, weapon: number, born: number): void {
    if ((this.point[1] as number) >= BUBBLE_DEPTH) return;
    const seed = hash(slot * 7919 + born * 104729 + frame * 31);
    if (unit(seed) > 2 / 3) return;
    const to = this.next(frame, weapon, TrailFlag.bubble);
    for (let c = 0; c < 3; c++)
      this.data[to + TrailFloat.from + c] =
        (this.point[c] as number) + unit(hash(seed + c + 1)) * 2 - 1;
    this.data[to + TrailFloat.to] = 40 + unit(hash(seed + 4)) * 30;
    this.data[to + TrailFloat.to + 1] = 1 + unit(hash(seed + 5)) * 2;
    this.data[to + TrailFloat.to + 2] = 0.3 + unit(hash(seed + 6)) * 0.3;
  }

  // The next piece in the ring: its first float, with its frame and word written.
  private next(frame: number, weapon: number, flags: number): number {
    const at = (this.written % this.room) * TRAIL_FLOATS;
    this.written++;
    this.data[at + TrailFloat.frame] = frame;
    this.words[at + TrailFloat.word] = (flags | (weapon << 16)) >>> 0;
    return at;
  }
}

/**
 * Where pieces [before, after) of a ring of `capacity` are: one or two runs
 * of (ring index, length), the whole ring when more were written than it holds.
 */
export function changedRuns(
  before: number,
  after: number,
  capacity: number,
  out: Int32Array,
): number {
  const count = Math.min(after - before, capacity);
  const start = count === capacity ? 0 : before % capacity;
  const first = Math.min(count, capacity - start);
  out[0] = start;
  out[1] = first;
  if (first === count) return 1;
  out[2] = 0;
  out[3] = count - first;
  return 2;
}
