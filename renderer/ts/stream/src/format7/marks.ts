// What the playback bar marks: a list that only grows. A chunk holds all of it up to its end.
import { GameEventLogHeader, GameEventRecord, Header } from "../../../scene/dist/interface.js";
import { REGION_FIELDS } from "../block/block-layout.ts";
import type { RegionWrite } from "../format/frame.ts";
import type { ColumnReader } from "./columns.ts";
import { sequenceIn } from "./lists.ts";
import { readAll } from "./records.ts";
import { MARK } from "./tables.ts";

export const MARKS_REGION = REGION_FIELDS.indexOf(Header.gameEventsOffset);
export const MARKS_HEADER_WORDS = GameEventLogHeader.bytes / 4;
const CAPACITY = 4096; // of the interface's log
const WORDS = GameEventRecord.bytes / 4;

export class MarksReader {
  private readonly records: Uint32Array;
  private given = -1; // how many the last region had

  constructor(c: ColumnReader) {
    this.records = readAll(c, MARK);
  }

  /** The region in `frame`, if there are more now. */
  next(frame: number): RegionWrite | null {
    const count = this.countIn(frame);
    if (count === this.given) return null;
    this.given = count;
    const words = new Uint32Array(MARKS_HEADER_WORDS + count * WORDS);
    words[GameEventLogHeader.sequence / 4] = sequenceIn(frame);
    words[GameEventLogHeader.count / 4] = count;
    words[GameEventLogHeader.capacity / 4] = CAPACITY;
    words[GameEventLogHeader.recordBytes / 4] = GameEventRecord.bytes;
    words[GameEventLogHeader.recordsOffset / 4] = GameEventLogHeader.bytes;
    words.set(this.records.subarray(0, count * WORDS), MARKS_HEADER_WORDS);
    return { region: MARKS_REGION, words };
  }

  private countIn(frame: number): number {
    let n = 0;
    while (n * WORDS < this.records.length && ((this.records[n * WORDS] as number) | 0) <= frame)
      n++;
    return n;
  }
}
