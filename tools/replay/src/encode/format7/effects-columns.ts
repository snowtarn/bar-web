// The shots, events and sounds of a chunk as columns.
import {
  EventRecord,
  EventType,
  ProjectileFlags,
  ProjectileRecord,
} from "../../../../../renderer/ts/scene/dist/interface.js";
import {
  isLargeBlast,
  LARGE_BLAST_FRAMES,
} from "../../../../../renderer/ts/stream/src/decode/large-blast.ts";
import { LEAD_IN_FRAMES } from "../../../../../renderer/ts/stream/src/format/frame.ts";
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  EVENT,
  FLYING,
  RECENT,
  RECENT_FEATURE,
  SHOT,
  SOUND,
} from "../../../../../renderer/ts/stream/src/format7/tables.ts";
import type { GameFrame, SlotWrite } from "../replay.ts";
import { Rows, toAge } from "./rows.ts";

const EVENT_WORDS = EventRecord.bytes / 4;

/** The shots in flight, over the chunks, and what is written of them in the open one. */
export class ShotsCollector {
  private readonly live = new Map<number, Uint32Array>(); // by slot
  private flying = new Rows(FLYING);
  private written = new Rows(SHOT);
  private gone: { t: number; slot: number }[] = [];

  /** Before the first frame of a chunk. */
  start(firstFrame: number): void {
    this.flying = new Rows(FLYING);
    this.written = new Rows(SHOT);
    this.gone = [];
    for (const [slot, words] of [...this.live].sort((a, b) => a[0] - b[0]))
      this.put(this.flying, 0, { slot, words }, firstFrame);
  }

  add(f: GameFrame, t: number): void {
    for (const s of f.projectiles)
      if (((s.words[ProjectileRecord.flags / 4] as number) & ProjectileFlags.Live) !== 0) {
        this.live.set(s.slot, s.words);
        this.put(this.written, t, s, f.frame);
      } else if (this.live.delete(s.slot)) this.gone.push({ t, slot: s.slot });
  }

  private put(rows: Rows, t: number, s: SlotWrite, frame: number): void {
    rows.add(t, s.words, (own) => {
      own[0] = s.slot;
      toAge(own, ProjectileRecord.frame, frame);
      toAge(own, ProjectileRecord.createdFrame, frame);
    });
  }

  finish(c: ColumnWriter): void {
    this.flying.put(c);
    this.written.putFramed(c);
    c.put(
      "shot.gone.frame",
      this.gone.map((g) => g.t),
    );
    c.put(
      "shot.gone.slot",
      this.gone.map((g) => g.slot),
    );
  }
}

const typeOf = (record: Uint32Array) => (record[EventRecord.type / 4] as number) & 0xff;
const isFeature = (record: Uint32Array) => typeOf(record) === EventType.Feature;

/** How many frames after its own an event is still written, for a seek to show what it left. */
const framesKept = (record: Uint32Array) =>
  isLargeBlast(record) ? LARGE_BLAST_FRAMES : LEAD_IN_FRAMES;

/** The events of the frames before the chunk, and of its own: the sounds apart. */
export class EventsCollector {
  private kept: { frame: number; record: Uint32Array }[] = []; // what a seek shows
  private recent = new Rows(RECENT);
  private recentFeatures = new Rows(RECENT_FEATURE);
  private events = new Rows(EVENT);
  private sounds = new Rows(SOUND);

  start(firstFrame: number): void {
    this.recent = new Rows(RECENT);
    this.recentFeatures = new Rows(RECENT_FEATURE);
    this.events = new Rows(EVENT);
    this.sounds = new Rows(SOUND);
    this.forget(firstFrame);
    for (const e of this.kept)
      this.put(isFeature(e.record) ? this.recentFeatures : this.recent, 0, e.record, firstFrame);
  }

  add(f: GameFrame, t: number): void {
    for (let at = 0; at < f.events.length; at += EVENT_WORDS) {
      const record = f.events.subarray(at, at + EVENT_WORDS);
      const isSound = typeOf(record) === EventType.Sound;
      if (!isSound) this.kept.push({ frame: f.frame, record });
      if (isFeature(record)) continue; // a reader makes them of the features written
      this.put(isSound ? this.sounds : this.events, t, record, f.frame);
    }
    this.forget(f.frame);
  }

  private forget(frame: number): void {
    this.kept = this.kept.filter((e) => e.frame > frame - 1 - framesKept(e.record));
  }

  private put(rows: Rows, t: number, record: Uint32Array, frame: number): void {
    rows.add(t, record, (own) => toAge(own, EventRecord.frame, frame));
  }

  finish(c: ColumnWriter): void {
    this.recent.put(c);
    this.recentFeatures.put(c);
    this.events.putFramed(c);
  }

  finishSounds(c: ColumnWriter): void {
    this.sounds.putFramed(c);
  }
}
