// The Sound events of a recording in a track of their own: a
// chunk's sound file holds the Sound events of the chunk's frames, and the
// chunk itself holds every other event. A viewer with the sound off never
// fetches the sound files, so sound adds nothing to the base stream.
// The decoder puts a frame's Sound events back among its events (after the
// others) when the sound track is wanted, so the block's event ring has them
// as the engine wrote them, but for their order among the other events.
//
// Stored per event: the frame (as its difference from the frame it was
// published in), channel and sound id, the source unit, team and flags, the
// epoch, the volume (exact) and the position: whole elmos in a quantised file
// (a sound's place needs no finer step), exact bits in a lossless one, as the
// residual from the last position of the same source and sound (a unit firing
// again is where it was). The rest of the record (the vector) is 0 for Sound.

import { EventRecord, EventType } from "../../../scene/dist/interface.js";
import {
  ByteSink,
  ByteSource,
  type PlaneCursor,
  unzigzag,
  WordColumn,
  zigzag,
} from "../format/columns.ts";
import {
  FLOAT_BITS,
  floatSteps,
  type Quantiser,
  residual,
  unresidual,
} from "../format/quantise.ts";
import {
  encodeTrackFile,
  readTrackHeader,
  type TrackKind,
  type TrackReader,
} from "./track-file.ts";

const SOUND_FILE: TrackKind = { name: "sound", magic: 0x53535242 /* "BRSS" */, version: 1 };
const POSITION_STEPS = 1; // whole elmos in a quantised file

const W = EventRecord.bytes / 4;
const WORD = {
  frame: EventRecord.frame / 4,
  type: EventRecord.type / 4, // type | kind << 8 | sound << 16
  position: EventRecord.position / 4,
  vector: EventRecord.vector / 4,
  volume: EventRecord.radius / 4,
  unit: EventRecord.unitId / 4,
  teamFlags: EventRecord.team / 4,
  epoch: EventRecord.epoch / 4,
};
const COLUMNS = ["frame", "sound", "unit", "teamFlags", "epoch", "volume", "x", "y", "z"] as const;
type Column = (typeof COLUMNS)[number];
const POSITION: Column[] = ["x", "y", "z"];

// A frame's Sound events, as event records (words, W each).
export interface SoundFrame {
  frame: number;
  events: Uint32Array;
}

function isSoundEvent(events: Uint32Array, at: number): boolean {
  return ((events[at + WORD.type] as number) & 0xff) === EventType.Sound;
}

// A frame's events split into the Sound events and the others, each in their order.
export function splitSoundEvents(events: Uint32Array): { rest: Uint32Array; sounds: Uint32Array } {
  const n = events.length / W;
  let sounds = 0;
  for (let e = 0; e < n; e++) if (isSoundEvent(events, e * W)) sounds++;
  if (sounds === 0) return { rest: events, sounds: new Uint32Array(0) };
  const rest = new Uint32Array((n - sounds) * W);
  const out = new Uint32Array(sounds * W);
  let r = 0;
  let s = 0;
  for (let e = 0; e < n; e++) {
    const record = events.subarray(e * W, (e + 1) * W);
    if (isSoundEvent(events, e * W)) out.set(record, W * s++);
    else rest.set(record, W * r++);
  }
  return { rest, sounds: out };
}

// The last position of each source and sound, as both sides hold it.
class Positions {
  private readonly last = new Map<number, number[]>();
  readonly q: Quantiser;

  constructor(quantised: boolean) {
    this.q = quantised ? floatSteps(POSITION_STEPS) : FLOAT_BITS;
  }

  predicted(key: number): number[] {
    return this.last.get(key) ?? [0, 0, 0];
  }

  hold(key: number, values: number[]): void {
    this.last.set(key, values);
  }
}

// The key of a source and sound (the source's unit id + 1, so that none is 0).
const keyOf = (unitPlusOne: number, typeWord: number) => unitPlusOne * 65536 + (typeWord >>> 16);

class SoundColumns {
  readonly counts = new ByteSink();
  private readonly columns = new Map<Column, WordColumn>(COLUMNS.map((c) => [c, new WordColumn()]));
  private readonly positions: Positions;

  constructor(quantised: boolean) {
    this.positions = new Positions(quantised);
  }

  private push(c: Column, value: number): void {
    (this.columns.get(c) as WordColumn).push(value);
  }

  frame(f: SoundFrame): void {
    const e = f.events;
    const n = e.length / W;
    this.counts.varint(n);
    for (let at = 0; at < n * W; at += W) this.event(f.frame, e, at);
  }

  private event(frame: number, e: Uint32Array, at: number): void {
    for (let k = 0; k < 3; k++)
      if (e[at + WORD.vector + k] !== 0) throw new Error("a Sound event with a vector");
    const unit = ((e[at + WORD.unit] as number) + 1) >>> 0;
    const type = e[at + WORD.type] as number;
    this.push("frame", zigzag(frame - (e[at + WORD.frame] as number)));
    this.push("sound", type >>> 8);
    this.push("unit", unit);
    this.push("teamFlags", e[at + WORD.teamFlags] as number);
    this.push("epoch", e[at + WORD.epoch] as number);
    this.push("volume", e[at + WORD.volume] as number);
    const key = keyOf(unit, type);
    const q = this.positions.q;
    const predicted = this.positions.predicted(key);
    const values = POSITION.map((_, k) => q.toInt(e[at + WORD.position + k] as number));
    for (let k = 0; k < 3; k++)
      this.push(
        POSITION[k] as Column,
        zigzag(residual(q, values[k] as number, predicted[k] as number)),
      );
    this.positions.hold(key, values);
  }

  encode(sink: ByteSink): void {
    sink.raw(this.counts.bytes());
    for (const c of this.columns.values()) sink.words(c.values());
  }
}

// A chunk's sound file: the Sound events of frames [firstFrame, firstFrame + count).
export function encodeSoundChunk(
  firstFrame: number,
  count: number,
  frames: SoundFrame[],
  quantised = false,
): Uint8Array {
  return encodeTrackFile(
    SOUND_FILE,
    { firstFrame, count },
    [quantised ? 1 : 0],
    new SoundColumns(quantised),
    frames,
    (frame) => ({ frame, events: NONE }),
  );
}

const NONE = new Uint32Array(0);

// A chunk's sound file read frame by frame. A sound track has no state: its
// `start` is an empty frame. A frame's events are a view of one buffer that the
// reader reuses: valid until the next frame is read (the decoder copies them).
export function soundChunkReader(bytes: Uint8Array): TrackReader<SoundFrame> {
  const source = new ByteSource(bytes);
  const { firstFrame, count, own } = readTrackHeader(source, SOUND_FILE);
  const positions = new Positions(own[0] === 1);
  const counts = new ByteSource(source.raw());
  const columns = new Map<Column, PlaneCursor>(COLUMNS.map((c) => [c, source.planes()]));
  const next = (c: Column) => (columns.get(c) as PlaneCursor).next();
  const event = (frame: number, out: Uint32Array, at: number) => {
    const sound = next("sound");
    const unit = next("unit");
    out[at + WORD.frame] = (frame - unzigzag(next("frame"))) >>> 0;
    out[at + WORD.type] = (EventType.Sound | (sound << 8)) >>> 0;
    out[at + WORD.unit] = (unit - 1) >>> 0;
    out[at + WORD.teamFlags] = next("teamFlags");
    out[at + WORD.epoch] = next("epoch");
    out[at + WORD.volume] = next("volume");
    const key = keyOf(unit, out[at + WORD.type] as number);
    const predicted = positions.predicted(key);
    const values = POSITION.map((c, k) =>
      unresidual(positions.q, predicted[k] as number, unzigzag(next(c))),
    );
    for (let k = 0; k < 3; k++)
      out[at + WORD.position + k] = positions.q.fromInt(values[k] as number);
    positions.hold(key, values);
  };
  let at = 0;
  let scratch = new Uint32Array(16 * W);
  const frame = (): SoundFrame => {
    if (at >= count) throw new Error("sound chunk read past its end");
    const f = firstFrame + at++;
    const n = counts.varint();
    if (n * W > scratch.length) scratch = new Uint32Array(n * W * 2);
    const events = scratch.subarray(0, n * W).fill(0);
    for (let e = 0; e < n; e++) event(f, events, e * W);
    return { frame: f, events };
  };
  return { firstFrame, count, start: { frame: firstFrame - 1, events: NONE }, next: frame };
}

// A frame's events with its Sound events after them, in `take(n)`'s words (a
// decoder's frame arena; a new array by default).
export function withSoundEvents(
  events: Uint32Array,
  sounds: Uint32Array,
  take: (n: number) => Uint32Array = (n) => new Uint32Array(n),
): Uint32Array {
  if (sounds.length === 0) return events;
  const out = take(events.length + sounds.length);
  out.set(events);
  out.set(sounds, events.length);
  return out;
}
