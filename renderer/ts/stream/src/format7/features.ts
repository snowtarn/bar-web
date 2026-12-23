// The features (trees, rocks, wrecks) of a chunk. All of them are listed in its world file; a
// chunk lists those that differ from that at its own start, and then what is written in its frames.
import {
  EventRecord,
  EventType,
  FeatureEventFlags,
  FeatureFlags,
  FeatureRecord,
} from "../../../scene/dist/interface.js";
import { LEAD_IN_FRAMES, type SlotWrite } from "../format/frame.ts";
import type { Span } from "./chunk.ts";
import type { ColumnReader } from "./columns.ts";
import { agesAndFrames, FramedRecords, readAll, type Table } from "./records.ts";
import { datedEvents, eventRows, eventsOf, frameOfEvent, slotWrites } from "./shots.ts";
import { ALL_FEATURES, CHANGED_FEATURE, FEATURE, RECENT_FEATURE } from "./tables.ts";

const WORDS = FeatureRecord.bytes / 4;

const EVENT_WORDS = EventRecord.bytes / 4;
const PLACE = FeatureRecord.position / 4;

/** Whether the slot holds a feature: one that is gone leaves an empty record. */
export const isThere = (words: Uint32Array): boolean =>
  (((words[FeatureRecord.featureDefId / 4] as number) >>> 24) & FeatureFlags.Live) !== 0;

function listed(c: ColumnReader, t: Table, frame: number): SlotWrite[] {
  const records = readAll(c, t);
  agesAndFrames(records, WORDS, FeatureRecord.frame, () => frame);
  return slotWrites(records, WORDS);
}

function eventsBefore(c: ColumnReader, firstFrame: number): Uint32Array[] {
  const events = eventRows(datedEvents(readAll(c, RECENT_FEATURE), () => firstFrame));
  for (const e of events)
    e[EventRecord.type / 4] = (e[EventRecord.type / 4] as number) | EventType.Feature;
  return events;
}

export class FeaturesReader {
  private readonly there = new Map<number, Uint32Array>(); // by id
  private readonly written: FramedRecords;
  private readonly firstFrame: number;
  private readonly events: Uint32Array[]; // of the frames before the chunk and those read

  constructor(world: ColumnReader, c: ColumnReader, { firstFrame, frames, worldFrame }: Span) {
    const start = [
      ...listed(world, ALL_FEATURES, worldFrame),
      ...listed(c, CHANGED_FEATURE, firstFrame),
    ];
    for (const s of start) this.set(s);
    this.firstFrame = firstFrame;
    this.events = eventsBefore(c, firstFrame);
    this.written = new FramedRecords(c, FEATURE, frames);
    const frameOf = (row: number) => firstFrame + (this.written.frames[row] as number);
    agesAndFrames(this.written.records, WORDS, FeatureRecord.frame, frameOf);
  }

  private set(s: SlotWrite): void {
    if (isThere(s.words)) this.there.set(s.slot, s.words);
    else this.there.delete(s.slot);
  }

  /** Goes on to frame `t` and gives what is written in it, with the interface's event of each. */
  next(t: number): { writes: SlotWrite[]; events: Uint32Array } {
    const writes = slotWrites(this.written.between(t, t), WORDS);
    const events = new Uint32Array(writes.length * EVENT_WORDS);
    writes.forEach((s, i) => {
      const before = this.there.get(s.slot);
      this.set(s);
      this.describe(s, before, events.subarray(i * EVENT_WORDS, (i + 1) * EVENT_WORDS));
    });
    this.events.push(...eventRows(events));
    return { writes, events };
  }

  /** The events of the last frames up to `t`, the one read last: a fresh wreck still burns. */
  eventsUpTo(t: number): Uint32Array {
    const first = this.firstFrame + t - LEAD_IN_FRAMES + 1;
    return eventsOf(this.events.filter((e) => frameOfEvent(e) >= first));
  }

  /** The event of a feature that is written: made, gone (then as it was) or only moved. */
  private describe(s: SlotWrite, before: Uint32Array | undefined, event: Uint32Array): void {
    const gone = !isThere(s.words);
    const words = gone && before ? before : s.words;
    const made = before ? 0 : FeatureEventFlags.Created;
    const packed = words[FeatureRecord.featureDefId / 4] as number; // type, team << 16
    event[EventRecord.frame / 4] = s.words[FeatureRecord.frame / 4] as number;
    event[EventRecord.type / 4] = (EventType.Feature | (packed << 16)) >>> 0;
    event.set(words.subarray(PLACE, PLACE + 3), EventRecord.position / 4);
    event[EventRecord.unitId / 4] = s.slot;
    event[EventRecord.team / 4] =
      ((packed >>> 16) & 0xff) | ((gone ? FeatureEventFlags.Removed : made) << 8);
  }

  /** Every feature there is. */
  held(): SlotWrite[] {
    return [...this.there].map(([slot, words]) => ({ slot, words }));
  }

  get count(): number {
    return this.there.size;
  }
}
