// Where an overlay's shape is: round a unit (it moves with the unit, and is left out while the
// unit is gone or not seen) or round a fixed place. Shared by the range rings and the minimap's
// shapes.

import type { UnitMirror } from "../units/unit-mirror.ts";
import { Seen, type Visibility } from "../units/unit-visibility.ts";

/** What places a shape: the unit it follows, or -1 for the fixed place (x, z). */
export interface Placed {
  unit: number;
  x: number;
  z: number;
}

/**
 * Writes the place's x, y, z into out[0 .. 3) (a fixed place's y is not set); false if its unit
 * is gone or not seen.
 */
export function placeOf(
  at: Placed,
  mirror: UnitMirror,
  view: Visibility,
  alpha: number,
  out: Float32Array,
): boolean {
  if (at.unit < 0) {
    out[0] = at.x;
    out[2] = at.z;
    return true;
  }
  if (!mirror.alive(at.unit)) return false;
  if (view.modeOf(at.unit, mirror.team[at.unit] as number) !== Seen.Visible) return false;
  mirror.interpolate(at.unit, alpha, out, 0);
  return true;
}
