// Shapes on the ground, as plain data the backends draw: selection rings under
// the selected units, shadow shapes (shadow-shapes.ts) under the units drawn as
// models. Written by the frame builder each frame into arrays that grow with
// the units (growth.ts).
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";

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
