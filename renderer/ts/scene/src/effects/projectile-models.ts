// Projectiles drawn as their weapon's model: missiles, rockets,
// starbursts, torpedoes, bombs and the shells that name one. Each drawn frame,
// every live projectile whose weapon names a loaded model becomes an instance
// of that model in its rest pose (the units' instance layout, unit-batches.ts),
// placed where the motion rule puts it at the drawn time and turned along its
// motion as the engine turns it (projectile-pose.ts), in its team's colour.
// Instances are grouped by model (one draw each; many weapons share a model).
// Beside the model, shots.ts draws a rocket's flame and other kinds' streaks.
//
// The rule for when a model is drawn: the projectile is in the view, in the
// shown team's sight, and its model is at least `minPixels` across on screen
// (the quality's projectileModelPixels: smaller, the streak alone shows it).
// Nothing is allocated per build.

import { type Growable, grown } from "../frame/growth.ts";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { makeRanges, setRestBases } from "../units/instance-ranges.ts";
import {
  frustumPlanes,
  INSTANCE_FLOATS,
  insideFrustum,
  type LodView,
  UNCUT,
} from "../units/unit-batches.ts";
import type { RestPoses } from "../units/unit-poses.ts";
import { PROJECTILE_MODEL_PIXELS } from "../viewer/quality.ts";
import { alongMotion, motionAt } from "./projectile-pose.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";

/** The engine moves a missile's model forward by this share of its radius. */
export const MISSILE_FORWARD = 0.9;

/** Whether the shown team sees world point (x, z) (always, without a team view). */
export type Sight = (x: number, z: number) => boolean;

/** In the place of a unit's state (unitLook, from 0 being built to 1 and up): a shot, lit as the engine lights one. */
const SHOT_LOOK = -1;

const NONE = -1;
const PLACED = 8; // x y z team, orientation

/** Which model each weapon's projectiles are drawn as: distinct model names, by weapon. */
export class WeaponModels {
  /** Distinct model names; a model's index is its place here, kept when the table is read again. */
  names: string[] = [];
  /** By weapon id: its model's index, or -1. */
  modelOf = new Int32Array(0);
  /** By weapon id: 1 if its model is moved forward (missiles). */
  forward = new Uint8Array(0);
  private weapons: string[] = []; // by weapon id: its name

  set(defs: readonly WeaponDefInfo[]): void {
    const index = new Map(this.names.map((name, model) => [name, model]));
    this.modelOf = new Int32Array(defs.length).fill(NONE);
    this.forward = new Uint8Array(defs.length);
    this.weapons = defs.map((def) => def.name);
    defs.forEach((def, id) => {
      if (!def.present || def.model === "") return;
      const name = def.model.toLowerCase();
      if (!index.has(name)) index.set(name, index.size);
      this.modelOf[id] = index.get(name) as number;
      this.forward[id] = def.kind === ShotKind.Missile ? 1 : 0;
    });
    this.names = [...index.keys()];
  }

  /** The model indices of the weapons of the unit named `unit`: BAR names a weapon after its unit. */
  modelsOf(unit: string): number[] {
    const models = new Set<number>();
    this.modelOf.forEach((model, id) => {
      if (model >= 0 && this.weapons[id]?.startsWith(`${unit}_`)) models.add(model);
    });
    return [...models];
  }

  /** The model index of a weapon id, or -1. */
  model(weapon: number): number {
    return weapon < this.modelOf.length ? (this.modelOf[weapon] as number) : NONE;
  }
}

export class ProjectileModels implements Growable {
  /** Model instances, by model, in the units' layout. */
  models: Float32Array;
  /** (model key, first instance, instance count) per drawn model. */
  ranges = new Uint32Array(3);
  rangeCount = 0;
  modelCount = 0;
  /** Model keys of projectile models start here (after the feature definitions'). */
  readonly keyBase: number;
  readonly weapons = new WeaponModels();
  /** Smaller on screen than this (pixels), a projectile keeps its streak alone. */
  minPixels: number = PROJECTILE_MODEL_PIXELS.standard;
  private radius = new Float32Array(0); // by model: the engine's radius once loaded, else 0
  private extent = new Float32Array(0); // by model: a sphere about its origin holding the mesh
  private perModel = new Uint32Array(0);
  private restBase = new Float32Array(0);
  private chosen: Int32Array; // by slot: the model drawn, or -1
  private placed: Float32Array; // by slot: x y z team, orientation
  private readonly motion = new Float32Array(6);
  private readonly planes = new Float32Array(24);

  constructor(slots: number, keyBase: number) {
    this.models = new Float32Array(slots * INSTANCE_FLOATS);
    this.chosen = new Int32Array(slots);
    this.placed = new Float32Array(slots * PLACED);
    this.keyBase = keyBase;
  }

  /** Makes room for `slots` projectile slots. */
  reserve(slots: number): void {
    this.models = grown(this.models, slots, INSTANCE_FLOATS);
    this.chosen = grown(this.chosen, slots);
    this.placed = grown(this.placed, slots, PLACED);
  }

  /**
   * The weapon table was read: which model each weapon is drawn as. It may be read again when
   * models are loaded, which they stay: nobody loads them twice.
   */
  setWeapons(defs: readonly WeaponDefInfo[]): void {
    this.weapons.set(defs);
    const count = Math.max(1, this.weapons.names.length);
    this.radius = grown(this.radius, count);
    this.extent = grown(this.extent, count);
    this.perModel = new Uint32Array(count);
    this.restBase = new Float32Array(count);
    this.ranges = new Uint32Array(count * 3);
  }

  /** The model key of model index `model`. */
  keyOf(model: number): number {
    return this.keyBase + model;
  }

  /**
   * A model is on the backend, under its key. radius: the engine's draw radius
   * (the file's, which moves a missile forward; often far smaller than the
   * model: a nuclear interceptor's is 1); extent: the radius of a sphere about
   * the model's origin that holds its mesh, which decides its size on screen.
   */
  modelLoaded(key: number, radius: number, extent: number): void {
    const model = key - this.keyBase;
    if (model < 0 || model >= this.radius.length) return;
    this.radius[model] = Math.max(radius, 1e-3);
    this.extent[model] = Math.max(extent, 1e-3);
  }

  /** Rebuilds the instances for drawn time `t` (frames); none when `t` is not finite. */
  build(
    shots: ProjectileInstances,
    t: number,
    view: LodView,
    sight: Sight,
    poses: RestPoses,
  ): void {
    this.perModel.fill(0);
    const slots = Number.isFinite(t) ? shots.slots : 0;
    frustumPlanes(view.viewProjection, this.planes);
    for (let slot = 0; slot < slots; slot++) this.choose(shots, slot, t, view, sight);
    this.modelCount = makeRanges(this, this.perModel, this.keyBase);
    setRestBases(this, this.keyBase, poses, this.restBase);
    this.write(slots);
  }

  // Whether slot `slot` is drawn as a model, and where: chosen and placed.
  private choose(
    shots: ProjectileInstances,
    slot: number,
    t: number,
    view: LodView,
    sight: Sight,
  ): void {
    this.chosen[slot] = NONE;
    const at = slot * PROJECTILE_FLOATS;
    const packed = shots.words[at + ProjectileFloat.kindWeapon] as number;
    if ((packed & 0xffff) === 0 || t < (shots.data[at + ProjectileFloat.born] as number)) return;
    const weapon = packed >>> 16;
    const model = this.weapons.model(weapon);
    const radius = model < 0 ? 0 : (this.radius[model] as number);
    if (radius === 0) return;
    this.place(shots, slot, t, weapon, radius);
    const p = slot * PLACED;
    const x = this.placed[p] as number;
    const y = this.placed[p + 1] as number;
    const z = this.placed[p + 2] as number;
    const extent = this.extent[model] as number;
    if (!insideFrustum(this.planes, x, y, z, extent) || !sight(x, z)) return;
    if (pixelsAcross(view, x, y, z, extent) < this.minPixels) return;
    this.chosen[slot] = model;
    this.perModel[model] = (this.perModel[model] as number) + 1;
  }

  // The slot's model place at time t: position (moved forward for missiles),
  // team, orientation along the motion.
  private place(
    shots: ProjectileInstances,
    slot: number,
    t: number,
    weapon: number,
    radius: number,
  ): void {
    const m = this.motion;
    motionAt(shots.data, slot, t, m);
    const speed = Math.sqrt((m[3] as number) ** 2 + (m[4] as number) ** 2 + (m[5] as number) ** 2);
    const ahead =
      this.weapons.forward[weapon] === 1 && speed > 0 ? (MISSILE_FORWARD * radius) / speed : 0;
    const p = slot * PLACED;
    for (let c = 0; c < 3; c++)
      this.placed[p + c] = (m[c] as number) + ahead * (m[3 + c] as number);
    this.placed[p + 3] = shots.team[slot] as number;
    alongMotion(m, 3, this.placed, p + 4);
  }

  private write(slots: number): void {
    for (let slot = 0; slot < slots; slot++) {
      const model = this.chosen[slot] as number;
      if (model < 0) continue;
      const at = (this.perModel[model] as number) * INSTANCE_FLOATS;
      this.perModel[model] = (this.perModel[model] as number) + 1;
      const from = slot * PLACED;
      for (let k = 0; k < PLACED; k++) this.models[at + k] = this.placed[from + k] as number;
      this.models[at + 8] = 1; // fade: the model, whole
      this.models[at + 9] = UNCUT;
      this.models[at + 10] = this.restBase[model] as number;
      this.models[at + 11] = SHOT_LOOK;
    }
  }
}

// How many pixels across a sphere of `radius` at (x, y, z) is.
function pixelsAcross(view: LodView, x: number, y: number, z: number, radius: number): number {
  const m = view.viewProjection;
  const w = (m[3] as number) * x + (m[7] as number) * y + (m[11] as number) * z + (m[15] as number);
  return (2 * radius * view.pixelsPerUnit) / Math.max(w, 1e-3);
}
