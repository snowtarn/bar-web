// The wakes as playing up to a jump's target would have laid them (wakes.ts), from where the units
// were in the frames before it, as far as the source of the frames has those.
import { FrameCopy } from "../reader/interface-reader.ts";
import { Flags } from "../reader/layout.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import type { Wakes } from "./wakes.ts";

/** Units of one frame before a jump's target, as the interface's records. */
export interface UnitsAt {
  readonly frame: number;
  readonly unitCount: number;
  readonly words: Uint32Array;
}

const NONE: readonly FrameCopy[] = [];

export class PastWakes {
  /** Gives the frames before the latest jump's target, the oldest first; without it none are known. */
  source: (() => readonly UnitsAt[]) | null = null;
  private readonly wakes: Wakes;
  private readonly mirror = new UnitMirror();
  /** Whether a unit was cloaked in the frame being laid, not whether it is at the target. */
  private readonly cloaked = (id: number) =>
    ((this.mirror.flags[id] as number) & Flags.Cloaked) !== 0;
  private before = NONE;
  /** The first frame read after the jump. */
  private target = -1;
  private due = false;

  constructor(wakes: Wakes) {
    this.wakes = wakes;
  }

  /** Time did not follow on: `target` is the first frame since. */
  jumped(target: number): void {
    this.target = target;
    this.before = (this.source?.() ?? []).map(copyOf);
    this.again();
  }

  /** What units leave has changed (a table or a model came in): it is laid again if no time has passed. */
  again(): void {
    this.due = this.before.length > 0;
  }

  /** Lays what is due, up to the frame `latest`. */
  lay(latest: FrameCopy): void {
    if (this.due) this.layThrough([...this.before, latest]);
    this.due = false;
    if (latest.frame !== this.target) this.before = NONE;
  }

  /** The wakes as playing through `frames` lays them, in place of those there are. */
  layThrough(frames: readonly FrameCopy[]): void {
    const { mirror, wakes } = this;
    mirror.restart();
    wakes.restart();
    for (const frame of frames) {
      mirror.reserve(frame.idLimit());
      mirror.apply(frame);
      wakes.advance(mirror, this.cloaked);
    }
  }
}

function copyOf({ frame, unitCount, words }: UnitsAt): FrameCopy {
  const copy = new FrameCopy(0);
  copy.words = words;
  copy.floats = new Float32Array(words.buffer, words.byteOffset, words.length);
  copy.frame = frame;
  copy.unitCount = unitCount;
  return copy;
}
