// What an ordinary explosion comes from, as far as the interface tells: its weapon's kind, its damage
// radius and, for a unit's death, its weapon's range. BAR gives units and buildings that die an explosion
// of their own, a weapon that nothing fires: its definition has no range, so the engine's 10 stands there.
// The raptors' have a range, and `_death` in their names.

import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";

/** What an explosion comes from. The small ones are those of a radius below SMALL. */
export const BLAST_CAUSES = [
  "shell",
  "bullet",
  "beam",
  "missile",
  "smallMissile",
  "flame",
  "treeFire",
  "death",
  "smallDeath",
  "large",
  "largeDeath",
] as const;
export type BlastCause = (typeof BLAST_CAUSES)[number];

/** Below this damage radius a hit is a small one. */
const SMALL = 22;
/** From this damage radius an explosion is a large one (blast-looks.ts BLAST_RADIUS.fusion). */
const LARGE = 150;
/** The range of a weapon whose definition has none: nothing fires it. */
const NO_RANGE = 10;

/** Explosions without a range that are no deaths: burning trees and what a D-gun leaves. */
const NO_DEATH = /^(treefire|dgun)/;

/** Whether `def` is what a unit or building explodes as when it dies. */
export function isDeath({ kind, range, name }: WeaponDefInfo): boolean {
  if (kind !== ShotKind.Cannon || NO_DEATH.test(name)) return false;
  return range <= NO_RANGE || name.includes("_death");
}

/** What an explosion of `def` with damage radius `radius` comes from, or null: it shows nothing. */
export function blastCause(def: WeaponDefInfo | undefined, radius: number): BlastCause | null {
  if (!def?.present || def.harmless) return null;
  if (isDeath(def)) return deathOf(radius);
  if (def.name.startsWith("treefire")) return "treeFire";
  if (def.kind === ShotKind.Flame) return "flame";
  if (def.kind === ShotKind.Beam || def.kind === ShotKind.Lightning) return "beam";
  if (def.kind === ShotKind.Missile || def.kind === ShotKind.Starburst)
    return radius < SMALL ? "smallMissile" : "missile";
  if (radius >= LARGE) return "large";
  return radius < SMALL ? "bullet" : "shell";
}

function deathOf(radius: number): BlastCause {
  if (radius >= LARGE) return "largeDeath";
  return radius < SMALL ? "smallDeath" : "death";
}
