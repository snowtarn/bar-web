// Which features are drawn, and how: wrecks, rocks and trees with a model
// as their model (in its rest pose, through the model pipeline), features the
// engine draws without one (its own tree types) as simple shapes, nothing for
// features the engine does not draw or that are too small on screen. Features
// rarely change, so the instances are only rebuilt when the features, their
// models or the camera changed (`dirty`). Instances use the units' layout
// (unit-batches.ts), grouped by model key; nothing is allocated per build.

import { type Growable, grown } from "../frame/growth.ts";
import { put } from "../math/put.ts";
import type { FeatureCopy } from "../reader/feature-copies.ts";
import { FEATURE_RECORD_WORDS, FeatureWord } from "../reader/layout.ts";
import { unpackOrientation } from "../reader/orientation.ts";
import type { FeatureDefInfo } from "../reader/records.ts";
import { makeRanges, setRestBases } from "./instance-ranges.ts";
import { ShadowRanges } from "./shadow-ranges.ts";
import {
  type DefShapes,
  frustumPlanes,
  INSTANCE_FLOATS,
  insideFrustum,
  type LodView,
  PICK_PIXELS,
  UNCUT,
} from "./unit-batches.ts";
import type { RestPoses } from "./unit-poses.ts";

/** A feature narrower than this on screen (pixels) is not drawn. */
export const MIN_FEATURE_PIXELS = 1.5;
/**
 * A feature further from the camera than this (view depth, world units) is not drawn: the
 * engine's FeatureDrawDistance (6000). It fades them out from 4500; we cut them, which is
 * what a phone zoomed out most needs (a thousand models a few pixels across).
 */
export const FEATURE_DRAW_DISTANCE = 6000;
/** Shapes for features without a model: box, tree (a cone). */
export const FeatureShape = { Box: 0, Tree: 1 } as const;
/** The shape an engine tree is drawn as: a cone this wide and high (world units). */
export const TREE_SHAPE = { radius: 12, height: 48 };
const DEFAULT_TREE = TREE_SHAPE;

/** The live features, kept from the copy's changes (a dense list of ids). */
export class LiveFeatures implements Growable {
  ids: Uint32Array;
  count = 0;
  private index: Int32Array; // per id: its place in ids, or -1

  constructor(slots: number) {
    this.ids = new Uint32Array(slots);
    this.index = new Int32Array(slots).fill(-1);
  }

  /** Makes room for feature ids below `slots`; the live ones are kept. */
  reserve(slots: number): void {
    this.ids = grown(this.ids, slots);
    this.index = grown(this.index, slots, 1, -1);
  }

  /** After a read: adds the slots that became live, drops those that were emptied. */
  update(copy: FeatureCopy): void {
    for (let c = 0; c < copy.changedCount; c++) {
      const id = copy.changed[c] as number;
      if (id >= this.index.length) continue;
      if (copy.live(id)) this.add(id);
      else this.remove(id);
    }
  }

  private add(id: number): void {
    if ((this.index[id] as number) >= 0) return;
    this.index[id] = this.count;
    this.ids[this.count++] = id;
  }

  private remove(id: number): void {
    const at = this.index[id] as number;
    if (at < 0) return;
    const last = this.ids[--this.count] as number;
    this.ids[at] = last;
    this.index[last] = at;
    this.index[id] = -1;
  }
}

/** Per feature definition: how it is drawn when it has no model (FeatureDefInfo). */
export function shapeSizes(defs: readonly FeatureDefInfo[]): Float32Array {
  const sizes = new Float32Array(Math.max(1, defs.length) * 4);
  defs.forEach((def, id) => {
    const radius = def.tree ? DEFAULT_TREE.radius : Math.max(def.footprintX, 8) / 2;
    const height = def.tree ? DEFAULT_TREE.height : def.height > 0 ? def.height : radius;
    sizes.set([radius, height, radius, def.tree ? FeatureShape.Tree : FeatureShape.Box], id * 4);
  });
  return sizes;
}

const PLACED = 8; // floats per feature in the place cache: x y z team, orientation
const SKIP = 0;
const MODEL = 1;
const SHAPE = 2;

export class FeatureBatches implements Growable {
  /** Model instances by model key, in the units' layout. */
  models: Float32Array;
  /** Shapes of features without a model, in the boxes' layout (definition in float 8). */
  others: Float32Array;
  /** (model key, first instance, instance count) per drawn definition. */
  readonly ranges: Uint32Array;
  rangeCount = 0;
  /** Those of the ranges that are drawn into the shadow map. */
  readonly casting: ShadowRanges;
  modelCount = 0;
  otherCount = 0;
  culled = 0;
  dirty = true;
  /** Features further than this (view depth) are not drawn; set `dirty` after changing it. */
  drawDistance = FEATURE_DRAW_DISTANCE;
  /** Model keys of feature definitions start here (after the unit definitions). */
  readonly keyBase: number;
  private kind: Uint8Array;
  private readonly perDef: Uint32Array;
  private readonly restBase: Float32Array; // per definition, for this build
  private placed: Float32Array; // per feature id: x y z team, orientation (as last refreshed)
  private defOf: Uint16Array; // per feature id
  private readonly planes = new Float32Array(24);

  constructor(slots: number, defCount: number, keyBase: number) {
    this.models = new Float32Array(slots * INSTANCE_FLOATS);
    this.others = new Float32Array(slots * INSTANCE_FLOATS);
    this.ranges = new Uint32Array(Math.max(1, defCount) * 3);
    this.kind = new Uint8Array(slots);
    this.perDef = new Uint32Array(Math.max(1, defCount));
    this.casting = new ShadowRanges(Math.max(1, defCount));
    this.restBase = new Float32Array(Math.max(1, defCount));
    this.placed = new Float32Array(slots * PLACED);
    this.defOf = new Uint16Array(slots);
    this.keyBase = keyBase;
  }

  /** Makes room for `slots` live features (the instances). */
  reserve(slots: number): void {
    this.models = grown(this.models, slots, INSTANCE_FLOATS);
    this.others = grown(this.others, slots, INSTANCE_FLOATS);
    this.kind = grown(this.kind, slots);
  }

  /** Makes room for feature ids below `slots`; the places kept are kept. */
  reserveIds(slots: number): void {
    this.placed = grown(this.placed, slots, PLACED);
    this.defOf = grown(this.defOf, slots);
  }

  /** After a read: takes the changed slots' places (position, team, orientation) and definitions. */
  refresh(copy: FeatureCopy): void {
    for (let c = 0; c < copy.changedCount; c++) {
      const id = copy.changed[c] as number;
      if (id >= this.defOf.length) continue;
      const w = id * FEATURE_RECORD_WORDS;
      const at = id * PLACED;
      for (let k = 0; k < 3; k++)
        this.placed[at + k] = copy.floats[w + FeatureWord.position + k] as number;
      this.placed[at + 3] = copy.team(id);
      const xy = copy.words[w + FeatureWord.orientationXY] as number;
      const zw = copy.words[w + FeatureWord.orientationZW] as number;
      unpackOrientation(xy, zw, this.placed, at + 4);
      this.defOf[id] = copy.def(id);
    }
    this.dirty = true;
  }

  /** Turns feature `id` to `orientation` until its slot is next refreshed. */
  turn(id: number, orientation: Float32Array): void {
    if (id >= this.defOf.length) return;
    this.placed.set(orientation, id * PLACED + 4);
    this.dirty = true;
  }

  /**
   * Rebuilds the instances of the live features. shapes: per feature
   * definition, the model's sphere (hasModel) or, for shapes, the size;
   * drawnAsShape: per definition, 1 if it is drawn as a shape when it has no model.
   */
  build(
    live: LiveFeatures,
    shapes: DefShapes,
    drawnAsShape: Uint8Array,
    view: LodView,
    poses: RestPoses,
  ): void {
    frustumPlanes(view.viewProjection, this.planes);
    this.perDef.fill(0);
    this.casting.begin();
    this.culled = 0;
    let others = 0;
    for (let i = 0; i < live.count; i++) {
      const id = live.ids[i] as number;
      const def = this.defOf[id] as number;
      const kind = this.classify(id, def, shapes, drawnAsShape, view);
      this.kind[i] = kind;
      if (kind === MODEL) this.perDef[def]++;
      else if (kind === SHAPE) others++;
      else this.culled++;
    }
    this.modelCount = makeRanges(this, this.perDef, this.keyBase);
    this.casting.take(this, view.casters?.stretch ?? 1, this.keyBase);
    setRestBases(this, this.keyBase, poses, this.restBase);
    this.otherCount = others;
    this.write(live);
    this.dirty = false;
  }

  /**
   * Picking from what the last build drew: the id of the drawn feature nearest the camera
   * whose sphere on screen holds pixel (x, y) of `view` (pixels from the top left of a view
   * `viewWidth` by `viewHeight`); -1 if none.
   */
  pickAt(live: LiveFeatures, shapes: DefShapes, view: LodView, x: number, y: number): number {
    let best = -1;
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < live.count; i++) {
      if (this.kind[i] === SKIP) continue;
      const id = live.ids[i] as number;
      const depth = this.depthUnder(id, shapes, view, x, y);
      if (depth >= 0 && depth < nearest) {
        nearest = depth;
        best = id;
      }
    }
    return best;
  }

  // Feature id's depth (clip w) if pixel (x, y) is on its sphere on screen; -1 if not.
  private depthUnder(id: number, shapes: DefShapes, view: LodView, x: number, y: number): number {
    const def = this.defOf[id] as number;
    const p = id * PLACED;
    const at = [
      this.placed[p] as number,
      (this.placed[p + 1] as number) + (shapes.centreY[def] as number),
      this.placed[p + 2] as number,
    ] as const;
    const m = view.viewProjection;
    const clip = (r: number) =>
      (m[r] as number) * at[0] +
      (m[4 + r] as number) * at[1] +
      (m[8 + r] as number) * at[2] +
      (m[12 + r] as number);
    const w = clip(3);
    if (w <= 1e-3) return -1;
    const sx = ((clip(0) / w + 1) / 2) * (view.viewWidth ?? 1);
    const sy = ((1 - clip(1) / w) / 2) * (view.viewHeight ?? 1);
    const half = Math.max(
      (Math.max(shapes.radius[def] as number, 1) * view.pixelsPerUnit) / w,
      PICK_PIXELS,
    );
    return Math.hypot(x - sx, y - sy) <= half ? w : -1;
  }

  private classify(
    id: number,
    def: number,
    shapes: DefShapes,
    drawnAsShape: Uint8Array,
    view: LodView,
  ): number {
    if (def >= shapes.radius.length) return SKIP;
    const model = shapes.hasModel[def] === 1;
    if (!model && drawnAsShape[def] !== 1) return SKIP;
    const p = id * PLACED;
    const x = this.placed[p] as number;
    const y = (this.placed[p + 1] as number) + (shapes.centreY[def] as number);
    const z = this.placed[p + 2] as number;
    const radius = Math.max(shapes.radius[def] as number, 1);
    if (
      !insideFrustum(this.planes, x, y, z, radius) &&
      !(model && view.casters?.castsInto(this.planes, x, y, z, radius))
    )
      return SKIP;
    const m = view.viewProjection;
    const w =
      (m[3] as number) * x + (m[7] as number) * y + (m[11] as number) * z + (m[15] as number);
    if (w > this.drawDistance) return SKIP;
    const pixels = (2 * radius * view.pixelsPerUnit) / Math.max(w, 1e-3);
    if (pixels < MIN_FEATURE_PIXELS) return SKIP;
    if (!model) return SHAPE;
    this.casting.add(def, pixels);
    return MODEL;
  }

  private write(live: LiveFeatures): void {
    let other = 0;
    for (let i = 0; i < live.count; i++) {
      const kind = this.kind[i] as number;
      if (kind === SKIP) continue;
      const id = live.ids[i] as number;
      const def = this.defOf[id] as number;
      if (kind === MODEL) {
        const at = (this.perDef[def] as number) * INSTANCE_FLOATS;
        this.perDef[def]++;
        this.place(id, this.models, at);
        // float 11: the feature's id (a unit's build progress; a feature is never built)
        put(this.models, at + 8, 1, UNCUT, this.restBase[def] as number, id);
      } else {
        const at = other++ * INSTANCE_FLOATS;
        this.place(id, this.others, at);
        put(this.others, at + 8, def, 0, 0, 1);
      }
    }
  }

  // x y z team, orientation.
  private place(id: number, out: Float32Array, at: number): void {
    const from = id * PLACED;
    for (let k = 0; k < PLACED; k++) out[at + k] = this.placed[from + k] as number;
  }
}
