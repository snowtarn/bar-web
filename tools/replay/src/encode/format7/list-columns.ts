// The lists the interface rewrites whole (lists.ts in the stream package) as columns.
import type {
  ColumnWriter,
  PlanOf,
} from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import type { List } from "../../../../../renderer/ts/stream/src/format7/lists.ts";
import {
  MARKS_HEADER_WORDS,
  MARKS_REGION,
} from "../../../../../renderer/ts/stream/src/format7/marks.ts";
import { MARK } from "../../../../../renderer/ts/stream/src/format7/tables.ts";
import type { GameFrame } from "../replay.ts";
import { EntriesCollector } from "./entry-columns.ts";
import { Rows } from "./rows.ts";

export class ListCollector {
  private readonly list: List;
  private readonly entries: EntriesCollector;
  private words: Uint32Array | null = null; // as last written, over the chunks

  constructor(list: List, planOf: PlanOf) {
    this.list = list;
    this.entries = new EntriesCollector(list.name, list.fields, planOf);
  }

  start(): void {
    this.entries.start();
    if (this.words) this.read(this.words);
  }

  add(f: GameFrame, t: number): void {
    const write = f.regions.findLast((r) => r.region === this.list.region);
    if (!write) return;
    this.words = write.words;
    this.read(write.words, t);
  }

  private read(region: Uint32Array, t?: number): void {
    const { words, headerWords, key } = this.list;
    const now = new Set<number>();
    for (let at = headerWords, place = 0; at < region.length; at += words, place++) {
      const record = region.subarray(at, at + words);
      const id = key === null ? place : (record[0] as number);
      this.entries.set(id, record, t);
      now.add(id);
    }
    if (t !== undefined)
      for (const id of this.entries.keys) if (!now.has(id)) this.entries.remove(id, t);
  }

  finish(c: ColumnWriter): void {
    this.entries.finish(c);
  }
}

/** What the playback bar marks: all of it so far. */
export class MarksCollector {
  private region: Uint32Array | null = null;

  add(f: GameFrame): void {
    this.region = f.regions.findLast((r) => r.region === MARKS_REGION)?.words ?? this.region;
  }

  finish(c: ColumnWriter): void {
    const rows = new Rows(MARK);
    const words = this.region ?? new Uint32Array(0);
    for (let at = MARKS_HEADER_WORDS; at < words.length; at += MARK.words)
      rows.add(0, words.subarray(at, at + MARK.words));
    rows.put(c);
  }
}
