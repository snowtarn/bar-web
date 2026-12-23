// Units the shown team is not shown although it sees the place they are at: they are cloaked. What they
// leave behind (wakes.ts) must not give them away.

/** Sight this far around a unit (elmos) says that it is not just leaving or entering it. */
const WELL_IN_SIGHT = 100;

/**
 * Whether a unit at (x, z) that the shown team is not shown hides there: the team sees the place and all
 * around it. At the edge of its sight the unit's own flags and the grid differ for some frames.
 */
export function hidesAt(sees: (x: number, z: number) => boolean, x: number, z: number): boolean {
  const d = WELL_IN_SIGHT;
  return sees(x, z) && sees(x - d, z) && sees(x + d, z) && sees(x, z - d) && sees(x, z + d);
}
