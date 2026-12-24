// Model instances are written grouped by model, one draw per group: ranges of
// (model key, first instance, count), in key order.

import type { RestPoses } from "./unit-poses.ts";

export interface InstanceRanges {
  ranges: Uint32Array;
  rangeCount: number;
  /** Per range: the level of detail its model is drawn at (level-choice.ts; absent: all as their own model). */
  levels?: Uint8Array;
}

/**
 * Makes the ranges of the instances counted per key in `counts` (key + keyBase
 * in the ranges); each count becomes where its key's next instance goes.
 * The instances start at `first`; returns where they end. With `levels`, each key has that many
 * counts, one per level of detail, and each in use is a range of its own.
 */
export function makeRanges(
  into: InstanceRanges,
  counts: Uint32Array,
  keyBase: number,
  first = 0,
  levels = 1,
): number {
  let next = first;
  into.rangeCount = 0;
  for (let k = 0; k < counts.length; k++) {
    const count = counts[k] as number;
    if (count === 0) continue;
    if (into.levels) into.levels[into.rangeCount] = k % levels;
    const r = into.rangeCount++ * 3;
    into.ranges[r] = keyBase + Math.floor(k / levels);
    into.ranges[r + 1] = next;
    into.ranges[r + 2] = count;
    counts[k] = next;
    next += count;
  }
  return next;
}

/** Writes where each range's model has its rest pose into restBase[key - keyBase]. */
export function setRestBases(
  from: InstanceRanges,
  keyBase: number,
  poses: RestPoses,
  restBase: Float32Array,
): void {
  for (let r = 0; r < from.rangeCount; r++) {
    const key = from.ranges[r * 3] as number;
    restBase[key - keyBase] = poses.restBaseOf(key);
  }
}
