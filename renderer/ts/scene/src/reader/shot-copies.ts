// The renderer's copies of the projectile table and of the event ring,
// filled by InterfaceReader.readProjectiles and readEvents. The projectile
// table grows with the slots in use (growth.ts), the event ring's copy is fixed.
import {
  EVENT_RECORD_WORDS,
  PROJECTILE_RECORD_WORDS,
  ProjectileFlags,
  ProjectileWord,
} from "./layout.ts";
import { projectileMotion } from "./projectile-motion.ts";
import { SlotCopy } from "./record-copy.ts";

// The projectile table, slot by slot, as last copied. After each read, `changed`
// lists the slots whose record changed (new keyframe, emptied) since the read before.
export class ProjectileCopy extends SlotCopy {
  slotsInUse = 0;

  constructor(slots: number) {
    super(PROJECTILE_RECORD_WORDS, slots);
  }

  /** Time did not follow on: the next read copies every slot in use again. */
  restart(): void {
    this.sequences.fill(0);
  }
}

// The events of the latest read: `count` records from index 0, in order.
// `next` is the ring count to read from next time; `lost` counts events that
// were overwritten before this reader got to them.
export class EventCopy {
  readonly words: Uint32Array;
  readonly floats: Float32Array;
  count = 0;
  next = -1; // -1: not started (the first read takes what the ring still holds)
  lost = 0;
  readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.words = new Uint32Array(capacity * EVENT_RECORD_WORDS);
    this.floats = new Float32Array(this.words.buffer);
  }
}

// Where the projectile in `slot` is at simulation time `time` (frames), by the
// interface's motion rule (projectile-motion.ts), into out[0 .. 3).
export function projectileAt(
  copy: ProjectileCopy,
  slot: number,
  time: number,
  out: Float32Array,
): void {
  const at = slot * PROJECTILE_RECORD_WORDS;
  const k = time - (copy.words[at + ProjectileWord.frame] | 0);
  projectileMotion(copy.floats, at, ProjectileWord, k, out, false);
}

// The positions of the live projectiles at `time` (for tests and camera choices; allocates).
export function livePositions(
  copy: ProjectileCopy,
  time: number,
  weapons: (weapon: number) => boolean = () => true,
): number[][] {
  const positions: number[][] = [];
  const out = new Float32Array(3);
  for (let slot = 0; slot < copy.slotsInUse; slot++) {
    const w = slot * PROJECTILE_RECORD_WORDS;
    const flags = copy.words[w + ProjectileWord.flags] as number;
    if ((flags & ProjectileFlags.Live) === 0) continue;
    if (!weapons((copy.words[w + ProjectileWord.kindTeamWeapon] as number) >>> 16)) continue;
    projectileAt(copy, slot, time, out);
    positions.push([...out]);
  }
  return positions;
}
