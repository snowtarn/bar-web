// Where the units near the water were in the frames before a seek's target: the renderer lays the
// foam behind them from it, as playing up to the target would have (scene's wakes.ts). Taken from
// the frames a seek decodes anyway, so nothing before the target's chunk is in it.
import { UnitRecord } from "../../../scene/dist/interface.js";
import type { StreamFrame } from "../format/frame.ts";

type FrameUnits = Pick<StreamFrame, "frame" | "units" | "unitCount">;

/** Some of a frame's units, as the interface's records. */
export interface UnitsAt {
  frame: number;
  unitCount: number;
  words: Uint32Array;
}

/** Frames from one kept to the next: ships leave foam every 6 frames. */
const STEP = 6;
/** Frames before the target that are kept: the longest that foam shows. */
const SPAN = 250;
/** Units higher than this (elmos) above the surface leave no foam. */
const HIGHEST = 12;

const WORDS = UnitRecord.bytes / 4;

export class UnitsBefore {
  readonly frames: UnitsAt[] = [];
  private readonly target: number;

  constructor(target: number) {
    this.target = target;
  }

  /** Whether a frame on the way to the target is kept, the oldest asked for first. */
  wants(frame: number): boolean {
    const ago = this.target - frame;
    const due = this.frames.length === 0 || ago % STEP === 0;
    return due && ago > 0 && ago <= SPAN;
  }

  /** Takes a frame on the way to the target, the oldest first. */
  add({ frame, units, unitCount }: FrameUnits): void {
    if (this.wants(frame)) this.frames.push(nearWater(frame, units, unitCount));
  }
}

function nearWater(frame: number, units: Uint32Array, count: number): UnitsAt {
  const heights = new Float32Array(units.buffer, units.byteOffset, units.length);
  const low = (r: number) => (heights[r * WORDS + UnitRecord.y / 4] as number) <= HIGHEST;
  let unitCount = 0;
  for (let r = 0; r < count; r++) if (low(r)) unitCount++;
  const words = new Uint32Array(unitCount * WORDS);
  let at = 0;
  for (let r = 0; r < count; r++) {
    if (!low(r)) continue;
    words.set(units.subarray(r * WORDS, (r + 1) * WORDS), at);
    at += WORDS;
  }
  return { frame, unitCount, words };
}
