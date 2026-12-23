// Which weapons paralyse, and the lightning where they explode. Older recordings do not say that a
// weapon paralyses, so there it comes from what BAR's definitions have in common: their names, and
// the pale blue (0.7, 0.7, 1) of all their beams.

import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";

/** The lightning of an EMP explosion. */
export interface EmpLook {
  /** How far a burst's streaks go (elmos). */
  reach: number;
  /** Bursts at once, and how far from the middle they are (elmos). */
  bursts: number;
  scatter: number;
  /** How often they come, ever weaker. */
  waves: number;
}

const NAMES =
  /^armemp_|_emp|empblast|paraly[sz]er|_lyzer|stiletto_bomb|shockwave_hllt|electric_(goo|melee)/i;

const near = (a: number, b: number) => Math.abs(a - b) < 0.02;

/** Whether `def` paralyses. */
export const isParalyser = (def: WeaponDefInfo): boolean =>
  def.damage > 0 ? def.paralyser : looksParalysing(def);

function looksParalysing({ name, kind, colour: [r, g, b] }: WeaponDefInfo): boolean {
  const pale = near(r, 0.7) && near(g, 0.7) && near(b, 1);
  return NAMES.test(name) || (kind === ShotKind.Beam && pale);
}

// The gadget's tiers, by the area a weapon affects (elmos): the reach of its 40 elmos, the bursts, and
// their distance as a share of the area.
const TIERS = [
  { area: 16, size: 0.7, bursts: 1, scatter: 0.34, waves: 1 },
  { area: 96, size: 1.05, bursts: 2, scatter: 0.5, waves: 1 },
  { area: 320, size: 1.65, bursts: 4, scatter: 0.68, waves: 1 },
  { area: Number.POSITIVE_INFINITY, size: 2.55, bursts: 7, scatter: 0.9, waves: 5 },
];
const REACH = 40;

/** The lightning where `def` explodes, or null: it does not paralyse. */
export function empLook(def: WeaponDefInfo): EmpLook | null {
  if (!isParalyser(def)) return null;
  const tier = TIERS.find(({ area }) => def.areaOfEffect <= area) as (typeof TIERS)[number];
  return {
    reach: REACH * tier.size,
    bursts: tier.bursts,
    scatter: def.areaOfEffect * tier.scatter,
    waves: tier.waves,
  };
}
