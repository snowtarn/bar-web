// The smoke and fire behind the pieces that fly from units and buildings that die, as BAR's gadget
// gfx_fire_smoke_gl4.lua makes them: every piece smokes, and three in ten burn too, some more than
// others. (A unit's script says which of its pieces burn or smoke, but BAR draws nothing by that: its
// definitions give the engine an empty effect for them, and the gadget throws dice for each.) The dice
// are a hash of the piece here, so that a piece burns or does not each time it is shown.
//
// The particles are laid as those of the fires are (fires.ts), each where the piece was at a frame.
// After a seek the last frames are laid again along the path that led to where the piece is. Not known
// then are its path before it bounced and the pieces that have landed.
//
// BAR draws the smoke twice, the second time lighter: here it is one layer, lighter and denser. Left out
// is that pieces of raptors trail nothing: the interface does not say what a piece is from.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import { ShotKind } from "../reader/layout.ts";
import { projectileMotion } from "../reader/projectile-motion.ts";
import { heightAt } from "../terrain/heights.ts";
import {
  Die,
  FireFloat,
  type FireParticles,
  type FireSource,
  How,
  Ring,
} from "./fire-particles.ts";
import { hash, unit } from "./random-hash.ts";
import { pieceSeed } from "./shards.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";

/** Pieces that trail something at most. */
const CAPACITY = 1024;
/** The share of the pieces that burn. */
const BURNING = 0.3;
/** Puffs of smoke a frame. */
const SMOKE_RATE = 1.4;
/** The gadget's scale for pieces of units of a radius from 12.5 elmos. */
const SCALE = 0.5;
/** The share of a piece's speed its smoke starts with. */
const CARRIED = 0.2;
/** The smoke's colour at its lightest, and its opacity, for BAR's two layers in one. */
const GREY = [0.85, 0.8, 0.75] as const;
const SMOKE_DENSITY = 1.9;
/** The flames' colour as they start; the shaders cool them. */
const YELLOW = [1.9, 1.33, 0.29] as const;
const FLAME_DENSITY = 1.7;
/** Frames until a piece's smoke has thinned by two thirds. */
const THINS = 240;

/** The engine slows a piece to this share each frame. */
const DRAG = 0.997;
/** Falling freely, a piece gains less than this a frame; one that has just bounced seems to gain more. */
const STRONGEST_GRAVITY = 0.5;

const X = ProjectileFloat.position;
const V = ProjectileFloat.velocity;
const A = ProjectileFloat.acceleration;

export class DebrisTrails implements FireSource {
  private readonly heightmap: Heightmap;
  private shots: ProjectileInstances | null = null;
  private readonly slots = new Int32Array(CAPACITY);
  private readonly seeds = new Int32Array(CAPACITY);
  private readonly heats = new Float32Array(CAPACITY); // 0: only smokes
  private count = 0;
  private readonly at = new Float32Array(6); // where a piece is, and its step there

  constructor(heightmap: Heightmap) {
    this.heightmap = heightmap;
  }

  /** Takes the pieces among the projectiles just decoded. */
  follow(shots: ProjectileInstances): void {
    this.shots = shots;
    this.count = 0;
    for (let slot = 0; slot < shots.slots && this.count < CAPACITY; slot++) {
      const word = shots.words[slot * PROJECTILE_FLOATS + ProjectileFloat.kindWeapon] as number;
      if ((word & 0xffff) === ShotKind.Debris) this.take(slot);
    }
  }

  private take(slot: number): void {
    const i = this.count++;
    this.slots[i] = slot;
    const seed = pieceSeed(this.bornOf(i), slot);
    this.seeds[i] = seed & 0xfffffff; // small enough for V8 to pass it without an object
    this.heats[i] = heatOf(seed);
  }

  want(f: number, particles: FireParticles): void {
    for (let i = 0; i < this.count; i++) {
      if (f < this.bornOf(i)) continue;
      particles.want(Ring.trailSmoke, SMOKE_RATE);
      if ((this.heats[i] as number) > 0) particles.want(Ring.trailFlame, 1);
    }
  }

  lay(f: number, particles: FireParticles): void {
    for (let i = 0; i < this.count; i++) {
      if (f < this.bornOf(i) || !this.flies(i, f)) continue;
      particles.seed((this.seeds[i] as number) + f * 104729);
      this.smoke(i, f, particles);
      if ((this.heats[i] as number) > 0) this.burn(i, f, particles);
    }
  }

  private bornOf(i: number): number {
    const at = (this.slots[i] as number) * PROJECTILE_FLOATS;
    return this.shots?.data[at + ProjectileFloat.born] as number;
  }

  // Whether piece i is known to have been in the air at frame f; `at` then says where.
  private flies(i: number, f: number): boolean {
    const { data } = this.shots as ProjectileInstances;
    const slot = (this.slots[i] as number) * PROJECTILE_FLOATS;
    const k = f - (data[slot + ProjectileFloat.frame] as number);
    if (k < 0 && !fellFreely(data, slot)) return false;
    pathAt(data, slot, k, this.at);
    const ground = heightAt(this.heightmap, this.at[0] as number, this.at[2] as number);
    return (this.at[1] as number) > Math.max(ground, 0);
  }

  private smoke(i: number, f: number, to: FireParticles): void {
    const { data, dice, how } = to;
    const burns = (this.heats[i] as number) > 0;
    const thinned = Math.max(1 - (0.66 * (f - this.bornOf(i))) / THINS, 0.33);
    const steady = unit(hash((this.seeds[i] as number) + 2)); // the piece's own share of the dice
    how[How.rate] = SMOKE_RATE;
    const count = to.count(Ring.trailSmoke);
    for (let n = 0; n < count; n++) {
      const at = to.make(Ring.trailSmoke, f);
      this.place(at, to);
      const size = dice[Die.size] as number;
      data[at + FireFloat.size] = (1 + 3 * size) * SCALE * (burns ? 1 : 0.75);
      const lasts = 0.7 * steady + 0.3 * (dice[Die.life] as number);
      data[at + FireFloat.life] = (14 + 20 * lasts) * (1 + size);
      const tone = 0.3 + 0.7 * (dice[Die.green] as number);
      for (let c = 0; c < 3; c++) data[at + FireFloat.colour + c] = tone * (GREY[c] as number);
      const dim = SMOKE_DENSITY * (0.25 + 0.75 * (dice[Die.alpha] as number)) * (burns ? 1 : 0.6);
      data[at + FireFloat.alpha] = dim * thinned;
    }
  }

  private burn(i: number, f: number, to: FireParticles): void {
    const { data, dice, how } = to;
    const heat = this.heats[i] as number;
    how[How.rate] = 1;
    const count = to.count(Ring.trailFlame);
    for (let n = 0; n < count; n++) {
      const at = to.make(Ring.trailFlame, f);
      this.place(at, to);
      data[at + FireFloat.size] = (1 + 3 * (dice[Die.size] as number)) * SCALE * 7.5 * heat;
      data[at + FireFloat.life] = (8 + 40 * (dice[Die.life] as number)) * heat;
      for (let c = 0; c < 3; c++) data[at + FireFloat.colour + c] = YELLOW[c] as number;
      data[at + FireFloat.seed] = (1 + 3 * (dice[Die.seed] as number)) / 6; // the fuller flames
      data[at + FireFloat.alpha] =
        FLAME_DENSITY * (0.55 + 0.2 * (dice[Die.alpha] as number)) * (0.5 + 0.5 * heat);
    }
  }

  // Places a particle at the piece, moving a little as it does.
  private place(at: number, { data, dice }: FireParticles): void {
    const p = this.at;
    data[at] = (p[0] as number) + (dice[Die.where] as number) - 0.5;
    data[at + 1] = (p[1] as number) + (dice[Die.along] as number);
    data[at + 2] = (p[2] as number) + (dice[Die.away] as number) - 0.5;
    const v = at + FireFloat.velocity;
    data[v] = CARRIED * (p[3] as number) + 0.13 * ((dice[Die.driftX] as number) - 0.5);
    data[v + 1] = CARRIED * (p[4] as number) + 0.03 + 0.1 * (dice[Die.rise] as number);
    data[v + 2] = CARRIED * (p[5] as number) + 0.13 * ((dice[Die.driftZ] as number) - 0.5);
  }
}

/** How strongly the piece of seed `piece` burns: 0.3 to 1, or 0 if it only smokes. */
export function heatOf(piece: number): number {
  return unit(hash(piece + 3)) < BURNING ? 0.3 + 0.7 * unit(hash(piece + 4)) : 0;
}

// Whether the keyframe at data[at ..] is of a piece that was falling freely until then.
function fellFreely(data: Float32Array, at: number): boolean {
  const gain = data[at + A + 1] as number;
  return gain < 0 && gain > -STRONGEST_GRAVITY;
}

/**
 * Where the piece with the keyframe at data[at ..] is k frames after it into out[0 .. 3), and its last
 * step into out[3 .. 6). After the keyframe by the interface's rule, as the piece is drawn. Before it as
 * the engine moved it (each frame its step gains gravity, then loses to drag): the rule's error grows
 * with the distance, to 14 elmos in 60 frames, this one's stays under a third of one.
 */
export function pathAt(data: Float32Array, at: number, k: number, out: Float32Array): void {
  if (k >= 0) {
    projectileMotion(data, at, ProjectileFloat, k, out, false);
    for (let c = 0; c < 3; c++)
      out[3 + c] = (data[at + V + c] as number) + k * (data[at + A + c] as number);
    return;
  }
  const back = 1 / DRAG;
  const steps = back ** -k;
  const sum = (steps - 1) / (back - 1);
  for (let c = 0; c < 3; c++) {
    const step = data[at + V + c] as number;
    const gravity = c === 1 ? step * (back - 1) + (data[at + A + 1] as number) : 0;
    out[c] = (data[at + X + c] as number) - step * sum + (gravity * (sum + k)) / (back - 1);
    out[3 + c] = step * steps - gravity * sum;
  }
}
