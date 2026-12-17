// Range rings on the ground, as plain data the backends draw: a thin ring of a
// colour round a unit (it moves with the unit) or round a place, following the
// terrain. The page says which rings there are (range-rings is its own list, set
// when the selection or the units change); each frame this writes where they are.

import type { UnitMirror } from "../units/unit-mirror.ts";
import type { Visibility } from "../units/unit-visibility.ts";
import { placeOf } from "./unit-place.ts";

/**
 * Floats per ring: x, z, radius (elmos), line width (CSS pixels), r, g, b, a, the arc's
 * start and end angle (radians), the camera distances where it starts to fade and where it
 * has faded out (0 and 0: no fade).
 */
export const RANGE_RING_FLOATS = 12;

/**
 * A ring's shape, which both backends' shaders read: segments over the arc, elmos above the
 * ground, and more of them per elmo of the camera's distance (a far ring is drawn at its
 * terrain's height with the depth buffer's precision, and a line between two samples can
 * pass through a hill between them).
 */
export const RANGE_RING = { segments: 128, lift: 2, liftPerDistance: 0.004 } as const;

const FULL_CIRCLE = 2 * Math.PI;

/** One ring the page asks for. */
export interface RangeRing {
  /** The unit it follows, or -1 for the fixed place (x, z). */
  unit: number;
  x: number;
  z: number;
  radius: number;
  /** Line width in CSS pixels. */
  width: number;
  colour: readonly [number, number, number, number];
  /** The part of the circle drawn, in radians from the +x axis towards +z (default: all of it). */
  arc?: readonly [number, number];
  /** Camera distances where the ring starts to fade and where it is gone (default: no fade). */
  fade?: readonly [number, number];
}

export class RangeRings {
  data = new Float32Array(0);
  count = 0;
  private asked: readonly RangeRing[] = [];
  private readonly place = new Float32Array(8);

  /** These are the rings from now on. */
  set(rings: readonly RangeRing[]): void {
    this.asked = rings;
    if (this.data.length < rings.length * RANGE_RING_FLOATS)
      this.data = new Float32Array(rings.length * RANGE_RING_FLOATS * 2);
  }

  /** Writes the rings that are in view: a unit's only while it is alive and seen. */
  write(mirror: UnitMirror, visibility: Visibility, alpha: number): void {
    let n = 0;
    for (const ring of this.asked) {
      if (!this.locate(ring, mirror, visibility, alpha)) continue;
      this.put(n++, ring);
    }
    this.count = n;
  }

  // The ring's centre into this.place[0 .. 3); false if its unit is gone or not seen.
  private locate(ring: RangeRing, mirror: UnitMirror, view: Visibility, alpha: number): boolean {
    return placeOf(ring, mirror, view, alpha, this.place);
  }

  private put(n: number, ring: RangeRing): void {
    const at = n * RANGE_RING_FLOATS;
    const d = this.data;
    d[at] = this.place[0] as number;
    d[at + 1] = this.place[2] as number;
    d[at + 2] = ring.radius;
    d[at + 3] = ring.width;
    d.set(ring.colour, at + 4);
    d.set(ring.arc ?? [0, FULL_CIRCLE], at + 8);
    d.set(ring.fade ?? [0, 0], at + 10);
  }
}
