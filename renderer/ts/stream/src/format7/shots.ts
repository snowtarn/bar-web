// The shots and the events of a chunk, as the interface's records.
import { EventRecord, ProjectileRecord } from "../../../scene/dist/interface.js";
import { isLargeBlast } from "../decode/large-blast.ts";
import { LEAD_IN_FRAMES, type SlotWrite } from "../format/frame.ts";
import type { ColumnReader } from "./columns.ts";
import { agesAndFrames, FramedRecords, readAll, startsOf } from "./records.ts";
import { EVENT, FLYING, RECENT, SHOT } from "./tables.ts";

const SHOT_WORDS = ProjectileRecord.bytes / 4;

/** Records whose first word is the slot they are written to. */
export function slotWrites(records: Uint32Array, words: number): SlotWrite[] {
  return Array.from({ length: records.length / words }, (_, i) => {
    const record = records.subarray(i * words, (i + 1) * words);
    return { slot: record[0] as number, words: record };
  });
}

function dated(records: Uint32Array, frameOf: (row: number) => number): Uint32Array {
  for (const at of [ProjectileRecord.frame, ProjectileRecord.createdFrame])
    agesAndFrames(records, SHOT_WORDS, at, frameOf);
  return records;
}

export class ShotsReader {
  private readonly live = new Map<number, Uint32Array>(); // by slot
  private readonly written: FramedRecords;
  private readonly gone: Uint32Array; // slots
  private readonly goneAt: Uint32Array;

  constructor(c: ColumnReader, firstFrame: number, frames: number) {
    for (const s of slotWrites(
      dated(readAll(c, FLYING), () => firstFrame),
      SHOT_WORDS,
    ))
      this.live.set(s.slot, s.words);
    this.written = new FramedRecords(c, SHOT, frames);
    dated(this.written.records, (row) => firstFrame + (this.written.frames[row] as number));
    this.gone = c.values("shot.gone.slot");
    this.goneAt = startsOf(c.values("shot.gone.frame"), frames);
  }

  /** Goes on to frame `t` and gives what is written in it. */
  next(t: number): SlotWrite[] {
    const gone = [...this.gone.subarray(this.goneAt[t], this.goneAt[t + 1])];
    const written = slotWrites(this.written.between(t, t), SHOT_WORDS);
    for (const slot of gone) this.live.delete(slot);
    for (const s of written) this.live.set(s.slot, s.words);
    return [...gone.map((slot) => ({ slot, words: new Uint32Array(SHOT_WORDS) })), ...written];
  }

  /** Every shot in flight. */
  held(): SlotWrite[] {
    return [...this.live].map(([slot, words]) => ({ slot, words }));
  }

  /** Slots in use, shots in flight, shots there was no room for (not recorded). */
  header(): [number, number, number] {
    let last = -1;
    for (const slot of this.live.keys()) last = Math.max(last, slot);
    return [last + 1, this.live.size, 0];
  }
}

const EVENT_WORDS = EventRecord.bytes / 4;

/** Events that say how long before a frame they were, as those of their frames. */
export function datedEvents(events: Uint32Array, frameOf: (row: number) => number): Uint32Array {
  agesAndFrames(events, EVENT_WORDS, EventRecord.frame, frameOf);
  return events;
}

export const frameOfEvent = (e: Uint32Array): number => (e[EventRecord.frame / 4] as number) | 0;

export function eventRows(events: Uint32Array): Uint32Array[] {
  return Array.from({ length: events.length / EVENT_WORDS }, (_, i) =>
    events.subarray(i * EVENT_WORDS, (i + 1) * EVENT_WORDS),
  );
}

/** The rows as one array. */
export function eventsOf(rows: Uint32Array[]): Uint32Array {
  const out = new Uint32Array(rows.length * EVENT_WORDS);
  rows.forEach((e, i) => {
    out.set(e, i * EVENT_WORDS);
  });
  return out;
}

export class EventsReader {
  private readonly firstFrame: number;
  private readonly recent: Uint32Array;
  private readonly written: FramedRecords;

  constructor(c: ColumnReader, firstFrame: number, frames: number) {
    this.firstFrame = firstFrame;
    this.recent = datedEvents(readAll(c, RECENT), () => firstFrame);
    this.written = new FramedRecords(c, EVENT, frames);
    const frameOf = (row: number) => firstFrame + (this.written.frames[row] as number);
    datedEvents(this.written.records, frameOf);
  }

  of(t: number): Uint32Array {
    return this.written.between(t, t);
  }

  /** The events of the frames up to `t` whose effects may still be seen in it. */
  upTo(t: number): Uint32Array {
    const first = this.firstFrame + t - LEAD_IN_FRAMES + 1;
    const all = [...eventRows(this.recent), ...eventRows(this.written.between(0, t))];
    return eventsOf(all.filter((e) => frameOfEvent(e) >= first || isLargeBlast(e)));
  }
}
