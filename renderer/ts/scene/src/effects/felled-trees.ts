// The trees that were felled lately, which of them burn, and how each falls.
// BAR's gadgets (gfx_tree_feller.lua, gfx_fire_gl4.lua) do not tell the
// interface about either, so both come from what it does carry:
//
// - A felling: the gadget destroys the tree and makes a new one of the same
//   kind in the same place in the same frame, which gives two Feature events.
// - Fire: a tree felled by an explosion burns, a crushed one does not. A
//   burning tree also spreads its fire with small explosions of its own
//   (weapons named treefire_*) just beside its foot. An explosion reaching a
//   felled tree later sets it alight too.
// - The fall: the gadget turns the tree over in 40 frames, but the interface
//   finds a feature's turn up to 64 frames late. So a tree stands until its
//   turn is known, then falls as the gadget's does, the way it is known to lie.
//
// After a seek the events of the last frames are read again, so a recent
// felling is found at its frame; a tree that lay before those burns only if
// one of its own small explosions is among them. Nothing is allocated per read.

import type { FeatureCopy } from "../reader/feature-copies.ts";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  FEATURE_RECORD_WORDS,
  FeatureEventFlags,
  FeatureWord,
} from "../reader/layout.ts";
import { unpackOrientation, upOf } from "../reader/orientation.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { hash, unit } from "./random-hash.ts";
import { isTreeFire } from "./weapon-looks.ts";

/** Felled trees kept at once (the oldest goes first). */
export const FELLED_CAPACITY = 256;

/** Frames a tree takes to turn over (the gadget's fallVisualFrames). */
export const FALL_FRAMES = 40;
/** Frames until the gadget counts a tree as fallen; its fire is timed from there. */
const FALLEN_AFTER = 55;
/** A fire fades from, and ends, this many frames after the fall, times its tree's life factor. */
const FADE_AFTER = 100;
const END_AFTER = 130;
/** The gadget's "large": trees of at least this height burn up to 40 % longer. */
const LARGE_HEIGHT = 65;

/** From this slope on a tree has turned over; less can be the slope it grew on. */
const LEANING_SLOPE = 0.7;
/** Sunk this far, a tree is on its way out: its fire is over. */
const SUNK = 0.5;

/** An explosion fells and lights a tree this far beyond its damage radius (elmos). */
const REACH = 30;
/** A burning tree's own explosions are this close to its foot. */
const OWN_FIRE_REACH = 14;
/** A tree whose own explosion shows it burning: it caught fire at its felling if that was this recent. */
const FIRST_OWN_FIRE = 25;
/** A turn is found about this long after the felling (the oldest a seek can say). */
const TURN_FOUND_AFTER = 55;
/** A fire known to burn at a frame burns this much longer at least. */
const KEEPS_BURNING = 30;

const NEVER = Number.POSITIVE_INFINITY;

export interface FelledTree {
  id: number;
  def: number;
  /** The frame it was felled. */
  felled: number;
  x: number;
  y: number;
  z: number;
  /** Which way it falls, a unit vector on the ground (0, 0: not known yet). */
  leanX: number;
  leanZ: number;
  /** The frame it starts to turn over as drawn; Infinity until its turn is known. */
  turns: number;
  /** The orientation last read, and its lean (radians). */
  readonly orientation: Float32Array;
  lean: number;
  /** Its drawn orientation is final. */
  settled: boolean;
  /** Its fire's first frame, the frame it starts to fade and its last; Infinity: not burning. */
  burns: number;
  fades: number;
  ends: number;
  /** Gone, or sinking into the ground. */
  gone: boolean;
  /** The frame its slot in the feature table was last written, as last read. */
  seen: number;
}

function newTree(): FelledTree {
  return {
    id: -1,
    def: 0,
    felled: 0,
    x: 0,
    y: 0,
    z: 0,
    leanX: 0,
    leanZ: 0,
    turns: NEVER,
    orientation: Float32Array.of(0, 0, 0, 1),
    lean: 0,
    settled: true,
    burns: NEVER,
    fades: NEVER,
    ends: NEVER,
    gone: false,
    seen: -1,
  };
}

/** How far over a tree has turned (radians) at `time`: the gadget's slope, 0.1 to 6.1, eased. */
export function leanAt(tree: FelledTree, time: number): number {
  if (time < tree.turns) return 0;
  const t = Math.min((time - tree.turns) / FALL_FRAMES, 1);
  return Math.atan(0.1 + 6 * t * t);
}

export class FelledTrees {
  private readonly trees = Array.from({ length: FELLED_CAPACITY }, newTree);
  private written = 0;
  private fresh = true; // no read yet since the start or a restart
  // By weapon: 0 lights nothing, 1 an explosion, 2 a burning tree's own.
  private lights = new Uint8Array(0);
  /** A feature definition's height (elmos). */
  private readonly heightOf: (def: number) => number;
  private readonly up = new Float32Array(3);
  private slope = 0;
  private readonly turned = new Float32Array(4);

  constructor(heightOf: (def: number) => number) {
    this.heightOf = heightOf;
  }

  get count(): number {
    return Math.min(this.written, FELLED_CAPACITY);
  }

  at(i: number): FelledTree {
    return this.trees[i] as FelledTree;
  }

  setWeapons(defs: readonly WeaponDefInfo[]): void {
    this.lights = Uint8Array.from(defs, (def) => {
      if (isTreeFire(def)) return 2;
      return def.present && !def.harmless ? 1 : 0;
    });
  }

  /** Time did not follow on: the trees go; the next read finds those still falling or burning. */
  restart(): void {
    this.written = 0;
    this.fresh = true;
  }

  /** Takes a read's events of `epoch` and the feature table after it. */
  read(events: EventCopy, epoch: number, features: FeatureCopy): void {
    this.takeFellings(events, epoch);
    this.takeExplosions(events, epoch, features);
    for (let i = 0; i < this.count; i++) this.follow(this.at(i), features);
    this.fresh = false;
  }

  private takeFellings(events: EventCopy, epoch: number): void {
    for (let i = 0; i < events.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (typeOf(events, at, epoch) !== EventType.Feature) continue;
      if (flagsOf(events, at) & FeatureEventFlags.Created && isRemade(events, at))
        this.fell(events, at);
    }
  }

  private fell(events: EventCopy, at: number): void {
    const { words, floats } = events;
    const tree = this.next(
      words[at + EventWord.unitId] as number,
      (words[at + EventWord.typeKindWeapon] as number) >>> 16,
      (words[at + EventWord.frame] as number) | 0,
    );
    tree.x = floats[at + EventWord.position] as number;
    tree.y = floats[at + EventWord.position + 1] as number;
    tree.z = floats[at + EventWord.position + 2] as number;
  }

  // The next tree in the ring, as a tree just felled, standing.
  private next(id: number, def: number, felled: number): FelledTree {
    const tree = this.at(this.written % FELLED_CAPACITY);
    this.written++;
    tree.id = id;
    tree.def = def;
    tree.felled = felled;
    tree.leanX = 0;
    tree.leanZ = 0;
    tree.turns = NEVER;
    tree.lean = 0;
    tree.settled = true;
    tree.burns = NEVER;
    tree.fades = NEVER;
    tree.ends = NEVER;
    tree.gone = false;
    tree.seen = -1;
    return tree;
  }

  private takeExplosions(events: EventCopy, epoch: number, features: FeatureCopy): void {
    if (this.count === 0 && !this.fresh) return;
    for (let i = 0; i < events.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (typeOf(events, at, epoch) !== EventType.Explosion) continue;
      const kind = this.lights[(events.words[at + EventWord.typeKindWeapon] as number) >>> 16];
      if (!kind) continue;
      const found = this.light(events, at, kind === 2);
      if (kind === 2 && !found && this.fresh) this.findLying(events, at, features);
    }
  }

  // Lights the trees an explosion reaches; returns whether it is one's own.
  private light(events: EventCopy, at: number, treeFire: boolean): boolean {
    const frame = (events.words[at + EventWord.frame] as number) | 0;
    const radius = events.floats[at + EventWord.radius] as number;
    let own = false;
    for (let i = 0; i < this.count; i++) {
      const tree = this.at(i);
      if (frame < tree.felled) continue;
      const away = this.distance(tree, events.floats, at + EventWord.position);
      if (treeFire && frame > tree.felled) {
        if (away > OWN_FIRE_REACH) continue;
        own = true;
        this.ignite(tree, frame - tree.felled <= FIRST_OWN_FIRE ? tree.felled : frame);
      } else if (away <= radius + (frame === tree.felled ? REACH : 0)) this.ignite(tree, frame);
    }
    return own;
  }

  // From a point at p[at..] to the nearest point of the standing trunk.
  private distance(tree: FelledTree, p: Float32Array, at: number): number {
    const y = p[at + 1] as number;
    const trunk = Math.min(Math.max(y, tree.y), tree.y + this.heightOf(tree.def));
    return Math.hypot((p[at] as number) - tree.x, y - trunk, (p[at + 2] as number) - tree.z);
  }

  private ignite(tree: FelledTree, frame: number): void {
    if (tree.burns !== NEVER || tree.gone || tree.y < 0) return; // none under water
    const life = this.lifeOf(tree);
    tree.burns = frame;
    tree.fades = tree.felled + FALLEN_AFTER + Math.round(FADE_AFTER * life);
    tree.ends = tree.felled + FALLEN_AFTER + Math.round(END_AFTER * life);
  }

  // The gadget's fire life: 2 ± 40 %, a large tree's up to 40 % more (its random numbers, here a hash).
  private lifeOf(tree: FelledTree): number {
    const seed = hash(tree.id * 7919 + tree.felled);
    const life = 2 * (0.6 + 0.8 * unit(seed));
    const large = this.heightOf(tree.def) >= LARGE_HEIGHT;
    return large ? life * (1 + 0.4 * unit(hash(seed + 1))) : life;
  }

  // The tree that lay before this read's events, whose own explosion is at `at`: it burns.
  private findLying(events: EventCopy, at: number, features: FeatureCopy): void {
    const frame = (events.words[at + EventWord.frame] as number) | 0;
    const x = events.floats[at + EventWord.position] as number;
    const z = events.floats[at + EventWord.position + 2] as number;
    for (let id = 0; id < features.capacity; id++) {
      if (!features.live(id)) continue;
      const w = id * FEATURE_RECORD_WORDS + FeatureWord.position;
      const dx = (features.floats[w] as number) - x;
      const dz = (features.floats[w + 2] as number) - z;
      if (dx * dx + dz * dz > OWN_FIRE_REACH ** 2) continue;
      this.measure(features, id);
      if (this.slope < LEANING_SLOPE) continue;
      this.adopt(features, id, w, frame);
      return;
    }
  }

  private adopt(features: FeatureCopy, id: number, w: number, frame: number): void {
    const found = features.words[id * FEATURE_RECORD_WORDS + FeatureWord.frame] as number;
    const tree = this.next(id, features.def(id), Math.min(found - TURN_FOUND_AFTER, frame - 1));
    tree.x = features.floats[w] as number;
    tree.y = features.floats[w + 1] as number;
    tree.z = features.floats[w + 2] as number;
    this.ignite(tree, tree.felled);
    tree.ends = Math.max(tree.ends, frame + KEEPS_BURNING);
  }

  // What the table says of a tree now: its turn, and whether it is going.
  private follow(tree: FelledTree, features: FeatureCopy): void {
    if (tree.gone) return;
    const w = tree.id * FEATURE_RECORD_WORDS;
    const y = features.floats[w + FeatureWord.position + 1] as number;
    const frame = (features.words[w + FeatureWord.frame] as number) | 0;
    if (frame === tree.seen) return;
    tree.seen = frame;
    if (!features.live(tree.id) || y < tree.y - SUNK) {
      tree.gone = true;
      tree.ends = Math.min(tree.ends, frame);
      return;
    }
    this.measure(features, tree.id);
    if (this.slope < LEANING_SLOPE) return;
    const lean = Math.atan(this.slope);
    if (tree.turns === NEVER) this.turn(tree, frame);
    tree.settled &&= lean === tree.lean;
    tree.lean = lean;
    tree.orientation.set(this.turned);
  }

  // The tree's turn is known: it falls from now on; one that lay before a seek lies.
  private turn(tree: FelledTree, frame: number): void {
    const x = this.up[0] as number;
    const z = this.up[2] as number;
    const across = Math.hypot(x, z);
    tree.leanX = x / across;
    tree.leanZ = z / across;
    tree.turns = this.fresh ? Number.NEGATIVE_INFINITY : frame;
  }

  // Reads a feature's orientation into `turned`, its up vector into `up` and its lean into `slope`.
  private measure(features: FeatureCopy, id: number): void {
    const w = id * FEATURE_RECORD_WORDS;
    const xy = features.words[w + FeatureWord.orientationXY] as number;
    const zw = features.words[w + FeatureWord.orientationZW] as number;
    unpackOrientation(xy, zw, this.turned, 0);
    const up = upOf(this.turned, 0, this.up);
    const across = Math.hypot(up[0] as number, up[2] as number);
    this.slope = across / Math.max(up[1] as number, 1e-3);
  }

  /**
   * Hands `place` the orientation at `time` of every tree on its way down,
   * and once more when it lies.
   */
  turnFalling(time: number, place: (id: number, orientation: Float32Array) => void): void {
    for (let i = 0; i < this.count; i++) {
      const tree = this.at(i);
      if (tree.settled || tree.gone) continue;
      drawnOrientation(tree, time, this.turned);
      place(tree.id, this.turned);
      tree.settled = time >= tree.turns + FALL_FRAMES;
    }
  }
}

// The event's type if it is of `epoch`, else none.
function typeOf(events: EventCopy, at: number, epoch: number): number {
  if (events.words[at + EventWord.epoch] !== epoch) return EventType.None;
  return (events.words[at + EventWord.typeKindWeapon] as number) & 0xff;
}

function flagsOf(events: EventCopy, at: number): number {
  return ((events.words[at + EventWord.teamFlagsDuration] as number) >>> 8) & 0xff;
}

// Whether the feature made by the event at `made` took the place of the same one, gone that
// frame. The events that announce the feature table after a seek name no place: no.
function isRemade(events: EventCopy, made: number): boolean {
  const x = events.words[made + EventWord.position] as number;
  const z = events.words[made + EventWord.position + 2] as number;
  if (x === 0 && z === 0) return false;
  const epoch = events.words[made + EventWord.epoch] as number;
  for (let i = 0; i < events.count; i++) {
    const at = i * EVENT_RECORD_WORDS;
    if (typeOf(events, at, epoch) !== EventType.Feature) continue;
    if (flagsOf(events, at) & FeatureEventFlags.Removed && sameTree(events, at, made)) return true;
  }
  return false;
}

// Whether the features of two events are of one kind, in one place, at one frame.
function sameTree(events: EventCopy, a: number, b: number): boolean {
  const { words } = events;
  return (
    words[a + EventWord.frame] === words[b + EventWord.frame] &&
    (words[a + EventWord.typeKindWeapon] as number) >>> 16 ===
      (words[b + EventWord.typeKindWeapon] as number) >>> 16 &&
    words[a + EventWord.position] === words[b + EventWord.position] &&
    words[a + EventWord.position + 2] === words[b + EventWord.position + 2]
  );
}

// The tree's orientation read, turned on (or back) towards where it falls to its lean at `time`.
function drawnOrientation(tree: FelledTree, time: number, out: Float32Array): void {
  const angle = leanAt(tree, time) - tree.lean;
  // about the level axis across the fall: (0, 1, 0) x (leanX, 0, leanZ)
  const s = Math.sin(angle / 2);
  const ax = tree.leanZ * s;
  const az = -tree.leanX * s;
  const aw = Math.cos(angle / 2);
  const x = tree.orientation[0] as number;
  const y = tree.orientation[1] as number;
  const z = tree.orientation[2] as number;
  const w = tree.orientation[3] as number;
  out[0] = aw * x + ax * w - az * y;
  out[1] = aw * y + az * x - ax * z;
  out[2] = aw * z + az * w + ax * y;
  out[3] = aw * w - ax * x - az * z;
}
