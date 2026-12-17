// Records copied out of the render interface block into the renderer's own
// memory, as words and as floats over the same bytes, grown by record (growth.ts).
import { type Growable, grown } from "../frame/growth.ts";

export class RecordCopy implements Growable {
  words: Uint32Array;
  floats: Float32Array;
  private readonly recordWords: number;

  constructor(recordWords: number, slots: number) {
    this.recordWords = recordWords;
    this.words = new Uint32Array(slots * recordWords);
    this.floats = new Float32Array(this.words.buffer);
  }

  /** Makes room for `slots` records; the records copied are kept. */
  reserve(slots: number): void {
    const words = grown(this.words, slots, this.recordWords);
    if (words === this.words) return;
    this.words = words;
    this.floats = new Float32Array(words.buffer);
  }
}

/**
 * A table copied slot by slot, each slot when its sequence changed. After each
 * read, `changed` lists the slots whose record changed since the read before.
 */
export class SlotCopy extends RecordCopy {
  sequences: Uint32Array; // per slot: the sequence copied (0: never)
  changed: Uint32Array;
  changedCount = 0;

  constructor(recordWords: number, slots: number) {
    super(recordWords, slots);
    this.sequences = new Uint32Array(slots);
    this.changed = new Uint32Array(slots);
  }

  /** The slots the copy has room for. */
  get capacity(): number {
    return this.sequences.length;
  }

  override reserve(slots: number): void {
    if (this.capacity >= slots) return;
    super.reserve(slots);
    this.sequences = grown(this.sequences, slots);
    this.changed = grown(this.changed, slots);
  }
}
