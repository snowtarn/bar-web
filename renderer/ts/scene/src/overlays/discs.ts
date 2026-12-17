// Discs on the ground, as plain data the backends draw: blob shadows
// under the mobile units drawn as models, selection rings under the
// selected units. Written by the frame builder each frame into arrays that
// grow with the units (growth.ts).
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { type DefShapes, INSTANCE_FLOATS } from "../units/unit-batches.ts";

/** A frame's discs: `count` of them from the start of `data`. */
export class Discs implements Growable {
  data: Float32Array;
  count = 0;
  private readonly floats: number;

  constructor(floats: number, slots = MIN_SLOTS) {
    this.floats = floats;
    this.data = new Float32Array(slots * floats);
  }

  reserve(slots: number): void {
    this.data = grown(this.data, slots, this.floats);
  }
}

/** Floats per selection ring: x, z, radius, team. */
export const RING_FLOATS = 4;

/**
 * A selection ring's shape, which both backends' shaders read: segments
 * around, its inner radius as a fraction of the outer, and how far above the
 * ground it is drawn (elmos).
 */
export const RING = { segments: 48, inner: 0.88, lift: 2 } as const;

/** How opaque a selection ring is by default (0..1). */
export const DEFAULT_SELECTION_ALPHA = 0.9;

/** Floats per disc: x, the height of the model's middle, z, its radius. */
export const BLOB_FLOATS = 4;

/** What the discs are made from: the model instances by definition (UnitBatches). */
export interface ModelInstances {
  readonly models: Float32Array;
  readonly ranges: Uint32Array;
  readonly rangeCount: number;
}

/**
 * Writes a disc per model instance of a definition with `casts[def]` set into
 * `out`; returns how many.
 */
export function writeBlobs(
  batches: ModelInstances,
  shapes: DefShapes,
  casts: Uint8Array,
  out: Float32Array,
): number {
  let n = 0;
  for (let r = 0; r < batches.rangeCount; r++) {
    const def = batches.ranges[r * 3] as number;
    if (casts[def] !== 1) continue;
    const first = batches.ranges[r * 3 + 1] as number;
    const count = batches.ranges[r * 3 + 2] as number;
    const middle = shapes.centreY[def] as number;
    const radius = shapes.radius[def] as number;
    for (let k = first; k < first + count && (n + 1) * BLOB_FLOATS <= out.length; k++) {
      const at = k * INSTANCE_FLOATS;
      const o = n++ * BLOB_FLOATS;
      out[o] = batches.models[at] as number;
      out[o + 1] = (batches.models[at + 1] as number) + middle;
      out[o + 2] = batches.models[at + 2] as number;
      out[o + 3] = radius;
    }
  }
  return n;
}
