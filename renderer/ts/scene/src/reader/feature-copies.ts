// The renderer's copy of the feature table, slot by slot, filled by
// InterfaceReader.readFeatures. It grows with the largest feature id seen; a
// change is a feature that appeared, moved, turned or went.
import { FEATURE_RECORD_WORDS, FeatureFlags, FeatureWord } from "./layout.ts";
import { SlotCopy } from "./record-copy.ts";

export class FeatureCopy extends SlotCopy {
  writes = -1; // the table's write count at the last read (-1: never read)
  lostEvents = 0; // the event copy's losses at the last read
  scans = 0; // reads that looked at every slot (the first, and after lost events)

  constructor(slots: number) {
    super(FEATURE_RECORD_WORDS, slots);
  }

  live(id: number): boolean {
    return ((this.packed(id) >>> 24) & FeatureFlags.Live) !== 0;
  }

  def(id: number): number {
    return this.packed(id) & 0xffff;
  }

  team(id: number): number {
    return (this.packed(id) >>> 16) & 0xff;
  }

  private packed(id: number): number {
    return this.words[id * FEATURE_RECORD_WORDS + FeatureWord.defTeamFlags] as number;
  }
}
