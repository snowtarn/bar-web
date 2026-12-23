// The first frame of a format 6 chunk repeats the features changed and the shots in flight before
// it. A record says in which frame it was written, so one that is the same as the slot's last is
// such a repetition and no new write.
import type { SlotWrite } from "../encode/replay.ts";

const same = (a: Uint32Array | undefined, b: Uint32Array) =>
  a?.every((word, k) => word === b[k]) ?? false;

export class NewWrites {
  private readonly last = new Map<number, Uint32Array>(); // by slot

  of(writes: SlotWrite[]): SlotWrite[] {
    return writes.filter(({ slot, words }) => {
      const isNew = !same(this.last.get(slot), words);
      this.last.set(slot, words);
      return isNew;
    });
  }
}
