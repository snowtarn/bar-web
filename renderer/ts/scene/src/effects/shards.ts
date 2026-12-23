// Pieces of metal: those of its model that the engine throws from a unit or a building that dies,
// tumbling and glowing at first. The interface has where each flies (its projectiles of the kind
// Debris), but not which piece of the model it is, so its size and form are made from its slot and the
// frame it was thrown in, and stay the same after a seek. The shaders (shards.wgsl, shards.vert/.frag)
// make each piece's form and turn it. Where one lands clouds.ts draws a small burst.
//
// With a team's view shown, a piece is drawn where it is in sight or the team's own. Nothing is
// allocated per frame.

import { ShotKind } from "../reader/layout.ts";
import { motionAt } from "./projectile-pose.ts";
import { hash, unit } from "./random-hash.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";
import type { ShownSight } from "./sight-watch.ts";

/** Pieces drawn at most. */
export const SHARD_CAPACITY = 2048;
/** Corners of a piece: four triangles. */
export const SHARD_VERTICES = 12;

/** Floats per piece drawn (webgpu's shaders/shards.wgsl `struct Shard`). */
export const SHARD_FLOATS = 8;
export const ShardFloat = {
  place: 0,
  size: 3, // half its length (elmos)
  turn: 4, // how far it has turned (radians)
  seed: 5, // 0..1: its form and the axis it turns about
  heat: 6, // 1 glowing, 0 cold
} as const;

/** Frames until a piece has cooled. */
const COOLS = 35;
/** Radians a frame a piece turns at most, as in the engine. */
const SPIN = 0.35;
const SIZE = 2.5;
const SIZE_SPREAD = 3;
/** One in this many pieces is drawn in the low preset. */
const THINNED = 3;

/** What a piece's random numbers come from: its slot and the frame it was thrown in. */
export const pieceSeed = (born: number, slot: number): number => hash(born * 7919 + slot);

/** Whether the piece with seed `seed` is drawn: every one, or not `full` (the low preset) one in THINNED. */
export const pieceShows = (seed: number, full: boolean): boolean => full || seed % THINNED === 0;

export class ShardInstances {
  /** The pieces at the time drawn (SHARD_FLOATS each). */
  readonly data = new Float32Array(SHARD_CAPACITY * SHARD_FLOATS);
  count = 0;
  /** Off: fewer pieces (the low preset). */
  full = true;

  private readonly motion = new Float32Array(6);

  /** Writes the pieces among `projectiles` that `sight` shows at simulation time `time`. */
  build(projectiles: ProjectileInstances, time: number, sight: ShownSight): void {
    this.count = 0;
    const slots = Number.isFinite(time) ? projectiles.slots : 0;
    for (let slot = 0; slot < slots; slot++) {
      const word = projectiles.words[slot * PROJECTILE_FLOATS + ProjectileFloat.kindWeapon];
      if (((word as number) & 0xffff) === ShotKind.Debris) this.add(projectiles, slot, time, sight);
    }
  }

  private add(shots: ProjectileInstances, slot: number, time: number, sight: ShownSight): void {
    const born = shots.data[slot * PROJECTILE_FLOATS + ProjectileFloat.born] as number;
    const age = time - born;
    const seed = pieceSeed(born, slot);
    if (age < 0 || this.count === SHARD_CAPACITY || !pieceShows(seed, this.full)) return;
    const { data, motion } = this;
    motionAt(shots.data, slot, time, motion);
    const shown = sight.sees(motion[0] as number, motion[2] as number);
    if (!shown && !sight.owns(shots.team[slot] as number)) return;
    const to = this.count++ * SHARD_FLOATS;
    for (let k = 0; k < 3; k++) data[to + k] = motion[k] as number;
    data[to + ShardFloat.size] = SIZE + SIZE_SPREAD * unit(hash(seed + 1)) ** 2;
    data[to + ShardFloat.turn] = age * SPIN * unit(hash(seed + 2));
    data[to + ShardFloat.seed] = unit(seed);
    data[to + ShardFloat.heat] = Math.max(0, 1 - age / COOLS);
  }
}
