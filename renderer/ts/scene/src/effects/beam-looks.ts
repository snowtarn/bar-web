// How a laser beam looks, per weapon definition. BAR draws its beams itself
// (its Beam Laser GL4 gadget) and hides the engine's by setting their thickness
// to almost nothing, so the interface's thickness of a beam weapon says nothing.
// The gadget's own thickness is not in the interface: it comes from a rule on
// the weapon's range and colour, fitted to BAR's definitions (half of them
// within a sixth, a few heavy ones off by half).

import { clamp } from "../math/clamp.ts";
import type { WeaponDefInfo } from "../reader/records.ts";

export interface BeamLook {
  colour: readonly [number, number, number];
  /** Half the width of the beam's body (elmos). */
  width: number;
  /** Half the size of the flare at the muzzle (elmos). */
  flare: number;
  /** Half the size of the glow where it hits (elmos); 0 for a weapon that does no damage. */
  hit: number;
  /** Frames the beam fades over once it is no longer fired. */
  fade: number;
  range: number;
}

/** A thickness below this is a beam hidden from the engine. */
const HIDDEN = 0.01;

// The gadget's factors (BEAM_WIDTH_MULT, FLARE_SIZE_MULT and the live flare's
// share) and BAR's usual laserflaresize (6 to 10 times the thickness).
const WIDTH_PER_THICKNESS = 0.3;
const FLARE_PER_THICKNESS = 8 * 0.7 * 0.77;
// Stand in for the sparks of BAR's laserhit effects, larger for a beam that
// damages an area.
const HIT_PER_THICKNESS = 5;
const HIT_PER_AREA = 0.5;

/** The look of the beams of weapon definition `def`. */
export function beamLook(def: WeaponDefInfo): BeamLook {
  const thickness = def.thickness > HIDDEN ? def.thickness : hiddenThickness(def);
  return {
    colour: def.colour,
    width: thickness * WIDTH_PER_THICKNESS,
    flare: thickness * FLARE_PER_THICKNESS,
    hit: def.harmless
      ? 0
      : Math.max(thickness * HIT_PER_THICKNESS, def.areaOfEffect * HIT_PER_AREA),
    fade: Math.round(3 + 5 * clamp((thickness - 1.5) / 3.5, 0, 1)),
    range: Math.max(def.range, 1),
  };
}

// Longer beams are thicker; BAR's pale beams (paralysers) are thin, its dark
// ones (heavy and sea lasers) thick.
function hiddenThickness(def: WeaponDefInfo): number {
  if (Math.min(...def.colour) >= 0.3) return clamp(def.range / 170, 1.1, 3.5);
  if (Math.max(...def.colour) < 0.7) return def.areaOfEffect < 20 ? 5.8 : 4.5;
  return clamp(1.1 + def.range / 300, 1.1, 6.5);
}
