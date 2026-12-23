// Pieces of dying units in the projectile table, for tests.

import {
  PROJECTILE_FLOATS,
  ProjectileFloat,
  ProjectileInstances,
} from "../effects/shot-instances.ts";
import { NO_WEAPON, ProjectileFlags, ProjectileWord, ShotKind } from "../reader/layout.ts";
import { ProjectileCopy } from "../reader/shot-copies.ts";

/** `slots` pieces of team 0 thrown at frame `born` from (400, y, 400), moving (1, 2, 0) a frame. */
export function thrown({ born = 100, slots = 1, kind = ShotKind.Debris as number, y = 60 } = {}) {
  const out = new ProjectileInstances(slots);
  for (let slot = 0; slot < slots; slot++) {
    const at = slot * PROJECTILE_FLOATS;
    out.data.set([400, y, 400, born, 1, 2, 0, born], at);
    out.words[at + ProjectileFloat.kindWeapon] = (kind | (NO_WEAPON << 16)) >>> 0;
  }
  out.slots = slots;
  return out;
}

/** The projectile table as read next: slot 0 holds a projectile made at frame `born`, or none. */
export function tableWith({ born }: { born?: number }): ProjectileCopy {
  const copy = new ProjectileCopy(1);
  if (born === undefined) return copy;
  copy.words[ProjectileWord.createdFrame] = born;
  copy.words[ProjectileWord.flags] = ProjectileFlags.Live;
  return copy;
}
