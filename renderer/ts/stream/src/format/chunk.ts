// One chunk of a recording: a few seconds of frames, decodable on its own. It
// starts with the full state at its first frame (every unit's record, the
// pieces of every unit, every projectile in flight, every feature that differs
// from the recording's initial feature table, every region such as the team
// states) and continues with what changed, frame by frame.
//
// The stored format: not the render interface's layout but columns
// by field (chunk-columns.ts), each field quantised as the recording's
// Quantisation says and stored only where it misses its prediction (unit
// records: unit-coder.ts; pieces: piece-coder.ts). The coders are the adapter
// between the two: they read the interface's records when encoding and give
// them back when decoding (block-writer.ts then writes them into a block).
// Projectiles, events, features and regions are stored exactly, at their own
// frame.
//
// The chunk is cut into segments of `segmentFrames` frames (one second), each
// holding the columns of its own frames, so that a reader decodes it segment
// by segment while the bytes arrive and never holds a whole chunk's columns
// (the coders' state carries over between segments). Layout: u32 n, n header
// words, then per segment u32 byteLength and its bytes. The chunk is then
// compressed as a whole by its container (Brotli or zstd).
import type { ArrayPool } from "../decode/array-pool.ts";
import type { FrameArena } from "../decode/frame-arena.ts";
import { ColumnSink, ColumnSource, columnNames, type Words } from "./chunk-columns.ts";
import { ByteSink, type PlaneCursor, unzigzag, zigzag } from "./columns.ts";
import { PIECE_WORDS, PieceDecoder, PieceEncoder } from "./piece-coder.ts";
import {
  QUANTISATION_WORDS,
  type Quantisation,
  quantisationOf,
  quantisationWords,
} from "./quantise.ts";
import { RegionDecoder, RegionEncoder } from "./region-coder.ts";
import { UNIT_WORDS, UnitDecoder, UnitEncoder } from "./unit-coder.ts";

export type { Words } from "./chunk-columns.ts";

const CHUNK_MAGIC = 0x43535242; // "BRSC"
const CHUNK_VERSION = 4;
const SEGMENT_FRAMES = 30; // at most 32: a segment's frame masks are 32 bits
// A chunk also carries the events of this many frames before it (not Feature
// events), for a reader that starts there: effects of events shortly before the
// first frame are still drawn (the renderer draws an explosion for up to 30 frames).
export const LEAD_IN_FRAMES = 60;
const FEATURE_EVENT = 4;

export interface SlotWrite {
  slot: number;
  words: Uint32Array;
}

export interface PieceWrite {
  id: number;
  entry: Uint32Array; // sequence, frame, firstRecord, pieceCount | unitDefId << 16
  records: Uint32Array;
}

// A region rewritten whole (REGION_FIELDS index), its words as the engine wrote them.
export interface RegionWrite {
  region: number;
  words: Uint32Array;
}

// A frame as the recorder's raw file gives it (tools/replay/src/encode/replay.ts).
export interface SourceFrame {
  frame: number;
  unitCount: number;
  units: Uint32Array;
  pieces: PieceWrite[];
  projectileHeader: Uint32Array; // slotsInUse, capacity, recordBytes, recordsOffset, liveCount, noRoom
  projectiles: SlotWrite[];
  events: Uint32Array;
  featureHeader: Uint32Array | null; // capacity, recordBytes, recordsOffset, liveCount, writes
  features: SlotWrite[];
  regions: RegionWrite[];
}

export interface PieceUpdate {
  id: number;
  countDef: number;
  entryFrame: number;
  records: Uint32Array; // all of the unit's records
}

// A frame as a chunk gives it back and the block writer publishes it: the
// interface's records again.
export interface StreamFrame {
  frame: number;
  units: Uint32Array;
  unitCount: number;
  pieces: PieceUpdate[];
  projectileHeader: [number, number, number]; // slotsInUse, liveCount, noRoom
  projectiles: SlotWrite[];
  events: Uint32Array;
  featureHeader: [number, number] | null; // liveCount, writes
  features: SlotWrite[];
  regions: RegionWrite[];
}

export interface ChunkOptions {
  quantisation: Quantisation;
  words: Words;
  segmentFrames?: number; // SEGMENT_FRAMES unless given
}

// What the encoder knows of the game so far (kept across chunks): the pieces
// of every unit, the projectiles in flight, the features, the regions.
export class StreamState {
  readonly pieces = new Map<number, PieceUpdate>();
  readonly projectiles = new Map<number, Uint32Array>();
  readonly features = new Map<number, Uint32Array>();
  readonly regions = new Map<number, Uint32Array>();
  private recent: { frame: number; words: Uint32Array }[] = []; // events of the last LEAD_IN_FRAMES
  readonly initialFeatures: Map<number, Uint32Array>;

  private readonly eventWords: number;

  // eventWords: an event record's words (the block's event ring says).
  constructor(initialFeatures: Map<number, Uint32Array>, eventWords = 12) {
    this.initialFeatures = initialFeatures;
    this.eventWords = eventWords;
    for (const [slot, words] of initialFeatures) this.features.set(slot, words);
  }

  apply(f: SourceFrame): void {
    for (const p of f.pieces) {
      const countDef = p.entry[3] as number;
      this.pieces.set(p.id, {
        id: p.id,
        countDef,
        entryFrame: p.entry[1] as number,
        records: p.records,
      });
    }
    for (const s of f.projectiles) {
      if (((s.words[15] as number) & 1) !== 0) this.projectiles.set(s.slot, s.words);
      else this.projectiles.delete(s.slot);
    }
    for (const s of f.features) this.features.set(s.slot, s.words);
    for (const r of f.regions) this.regions.set(r.region, r.words);
    this.noteEvents(f);
  }

  private noteEvents(f: SourceFrame): void {
    const w = this.eventWords;
    this.recent = this.recent.filter((e) => e.frame > f.frame - LEAD_IN_FRAMES);
    for (let e = 0; e < f.events.length / w; e++) {
      const words = f.events.subarray(e * w, (e + 1) * w);
      if (((words[1] as number) & 0xff) !== FEATURE_EVENT)
        this.recent.push({ frame: f.frame, words });
    }
  }

  // The events of the LEAD_IN_FRAMES frames before `frame` (state not yet past it).
  leadIn(frame: number, w: number): Uint32Array {
    const kept = this.recent.filter((e) => e.frame > frame - 1 - LEAD_IN_FRAMES && e.frame < frame);
    const out = new Uint32Array(kept.length * w);
    for (const [i, e] of kept.entries()) out.set(e.words.subarray(0, w), i * w);
    return out;
  }
}

// ---- the header ----

const FIXED_HEADER_WORDS = 10;

function header(o: ChunkOptions, firstFrame: number, frameCount: number): Uint32Array {
  const w = o.words;
  return Uint32Array.from([
    CHUNK_MAGIC,
    CHUNK_VERSION,
    firstFrame >>> 0,
    frameCount,
    o.segmentFrames ?? SEGMENT_FRAMES,
    w.unit,
    w.piece,
    w.projectile,
    w.event,
    w.feature,
    ...quantisationWords(o.quantisation),
  ]);
}

interface ChunkHeader {
  firstFrame: number;
  frames: number;
  segmentFrames: number;
  options: ChunkOptions;
}

export function parseChunkHeader(words: Uint32Array): ChunkHeader {
  if (words.length < 2 || words[0] !== CHUNK_MAGIC) throw new Error("not a chunk (magic)");
  if (words[1] !== CHUNK_VERSION)
    throw new Error(
      `chunk format ${words[1]}; this player reads format ${CHUNK_VERSION} (encode the recording again from its raw file)`,
    );
  if (words.length < FIXED_HEADER_WORDS + QUANTISATION_WORDS) throw new Error("chunk header short");
  const segmentFrames = words[4] as number;
  const words_: Words = {
    unit: words[5] as number,
    piece: words[6] as number,
    projectile: words[7] as number,
    event: words[8] as number,
    feature: words[9] as number,
  };
  if (words_.unit !== UNIT_WORDS || words_.piece !== PIECE_WORDS)
    throw new Error(`chunk of unit records of ${words_.unit} words, pieces of ${words_.piece}`);
  return {
    firstFrame: (words[2] as number) | 0,
    frames: words[3] as number,
    segmentFrames,
    options: {
      quantisation: quantisationOf(words.subarray(FIXED_HEADER_WORDS)),
      words: words_,
      segmentFrames,
    },
  };
}

// ---- encoding ----

// Encodes a chunk one frame at a time, so that a caller need not hold the
// chunk's frames: add each frame as it is made, then finish. Each segment's
// columns become bytes as soon as the segment is full. Advances `state`.
export class ChunkBuilder {
  private readonly o: ChunkOptions;
  private readonly per: number;
  private readonly enc: ChunkEncoder;
  private readonly segments: Uint8Array[] = [];
  private firstFrame = 0;
  private count = 0;
  private columns: ColumnSink | null = null;

  constructor(state: StreamState, o: ChunkOptions) {
    this.o = o;
    this.per = o.segmentFrames ?? SEGMENT_FRAMES;
    this.enc = new ChunkEncoder(o, state);
  }

  add(f: SourceFrame): void {
    if (this.count === 0) this.firstFrame = f.frame;
    const t = this.count % this.per;
    this.columns ??= new ColumnSink(columnNames(this.o.words));
    this.enc.frame(f, this.count, t, this.columns);
    this.count++;
    if (t + 1 === this.per) this.endSegment();
  }

  private endSegment(): void {
    const c = this.columns as ColumnSink;
    this.enc.endSegment(c);
    const segment = new ByteSink();
    c.encode(segment);
    this.segments.push(segment.bytes());
    this.columns = null;
  }

  // The chunk's bytes: its header, then each segment after its length, in one buffer of the
  // exact size (a chunk is tens of MB late in a big game; a growing sink would hold twice that
  // until the collector ran).
  finish(): Uint8Array {
    if (this.columns) this.endSegment();
    const h = header(this.o, this.firstFrame, this.count);
    const segments = this.segments.splice(0);
    const size = 4 + 4 * h.length + segments.reduce((n, s) => n + 4 + s.length, 0);
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    let at = 0;
    const word = (value: number) => {
      view.setUint32(at, value, true);
      at += 4;
    };
    word(h.length);
    for (const w of h) word(w);
    for (const bytes of segments) {
      word(bytes.length);
      out.set(bytes, at);
      at += bytes.length;
    }
    return out;
  }
}

// Encodes frames (consecutive, the first one starting the chunk); `state` is
// what was known before the first frame and is brought up to the last.
export function encodeChunk(
  frames: SourceFrame[],
  state: StreamState,
  o: ChunkOptions,
): Uint8Array {
  const chunk = new ChunkBuilder(state, o);
  for (const f of frames) chunk.add(f);
  return chunk.finish();
}

// A keyframe's slots: the frame's own writes (removals included), then every
// other slot the state holds.
function withState(writes: SlotWrite[], state: Map<number, Uint32Array>): SlotWrite[] {
  const written = new Set(writes.map((w) => w.slot));
  return [
    ...writes,
    ...[...state].filter(([slot]) => !written.has(slot)).map(([slot, words]) => ({ slot, words })),
  ];
}

function regionsWithState(writes: RegionWrite[], state: Map<number, Uint32Array>): RegionWrite[] {
  const written = new Set(writes.map((w) => w.region));
  return [
    ...writes,
    ...[...state]
      .filter(([region]) => !written.has(region))
      .map(([region, words]) => ({ region, words })),
  ];
}

class ChunkEncoder {
  private readonly o: ChunkOptions;
  private readonly state: StreamState;
  private readonly units: UnitEncoder;
  private readonly pieces: PieceEncoder;
  private readonly regions = new RegionEncoder();

  constructor(o: ChunkOptions, state: StreamState) {
    this.o = o;
    this.state = state;
    this.units = new UnitEncoder(o.quantisation);
    this.pieces = new PieceEncoder(o.quantisation);
  }

  // Frame `index` of the chunk, frame `t` of its segment.
  frame(f: SourceFrame, index: number, t: number, c: ColumnSink): void {
    if (index === 0) this.eventList(this.state.leadIn(f.frame, this.o.words.event), f.frame, c);
    this.state.apply(f);
    const keyframe = index === 0;
    c.count(f.unitCount);
    const w = this.o.words.unit;
    for (let r = 0; r < f.unitCount; r++)
      this.units.encode(f.units.subarray(r * w, (r + 1) * w), t, c);
    this.pieces.encode(keyframe ? this.keyframePieces(f) : this.updatedPieces(f), f.frame, t, c);
    this.projectiles(
      keyframe ? withState(f.projectiles, this.state.projectiles) : f.projectiles,
      f,
      c,
    );
    this.eventList(f.events, f.frame, c);
    this.features(
      keyframe ? withState(f.features, this.changedFeatures()) : f.features,
      f,
      keyframe,
      c,
    );
    this.regions.encode(keyframe ? regionsWithState(f.regions, this.state.regions) : f.regions, c);
  }

  endSegment(c: ColumnSink): void {
    this.units.endSegment(c);
    this.pieces.endSegment(c);
  }

  private keyframePieces(f: SourceFrame): PieceUpdate[] {
    const out: PieceUpdate[] = [];
    for (let r = 0; r < f.unitCount; r++) {
      const p = this.state.pieces.get(f.units[r * this.o.words.unit] as number);
      if (p) out.push(p);
    }
    return out;
  }

  private updatedPieces(f: SourceFrame): PieceUpdate[] {
    return f.pieces.map((p) => this.state.pieces.get(p.id) as PieceUpdate);
  }

  private projectiles(writes: SlotWrite[], f: SourceFrame, c: ColumnSink): void {
    const h = f.projectileHeader;
    c.push("projectile.header", h[0] as number);
    c.push("projectile.header", h[4] as number);
    c.push("projectile.header", h[5] as number);
    c.count(writes.length);
    for (const s of writes) {
      c.push("projectile.slot", s.slot);
      for (let k = 1; k < this.o.words.projectile; k++) {
        const value = s.words[k] as number;
        c.push(`projectile.w${k}`, k === 1 || k === 14 ? zigzag(f.frame - value) : value);
      }
    }
  }

  private eventList(events: Uint32Array, frame: number, c: ColumnSink): void {
    const w = this.o.words.event;
    const n = events.length / w;
    c.count(n);
    for (let e = 0; e < n; e++)
      for (let k = 0; k < w; k++) {
        const value = events[e * w + k] as number;
        c.push(`event.w${k}`, k === 0 ? zigzag(frame - value) : value);
      }
  }

  // Features that differ from the recording's initial table.
  private changedFeatures(): Map<number, Uint32Array> {
    const out = new Map<number, Uint32Array>();
    for (const [slot, words] of this.state.features)
      if (words !== this.state.initialFeatures.get(slot)) out.set(slot, words);
    return out;
  }

  private features(writes: SlotWrite[], f: SourceFrame, keyframe: boolean, c: ColumnSink): void {
    const header = f.featureHeader;
    c.count(header || keyframe ? 1 : 0);
    if (header || keyframe) {
      c.push("feature.header", header ? (header[3] as number) : 0);
      c.push("feature.header", header ? (header[4] as number) : 0xffffffff);
    }
    c.count(writes.length);
    for (const s of writes) {
      c.push("feature.slot", s.slot);
      for (let k = 1; k < this.o.words.feature; k++) {
        const value = s.words[k] as number;
        c.push(`feature.w${k}`, k === 1 ? zigzag(f.frame - value) : value);
      }
    }
  }
}

// ---- decoding ----

// Decodes a chunk frame by frame: give it each segment's bytes as they come
// (beginSegment), then take its frames (frame) in order. Holds one segment.
export class ChunkReader {
  readonly header: ChunkHeader;
  private cursors: ColumnSource | null = null;
  private index = 0; // frames read
  private leadInEvents: Uint32Array | null = null;
  private readonly o: ChunkOptions;
  private readonly names: string[];
  private readonly units: UnitDecoder;
  private readonly pieceDecoder: PieceDecoder;
  private readonly regionDecoder = new RegionDecoder();
  private readonly arena: FrameArena | null;
  private readonly segmentColumns = new Map<string, PlaneCursor[]>(); // columnsOf's, for this segment

  // pool: where the per-unit tables come from and go back to (release). With
  // `arena`, a frame's arrays are views into it, valid until the next frame is read.
  constructor(header: ChunkHeader, pool?: ArrayPool, arena?: FrameArena) {
    this.arena = arena ?? null;
    this.header = header;
    this.o = header.options;
    this.names = columnNames(this.o.words);
    this.units = new UnitDecoder(this.o.quantisation, pool);
    this.pieceDecoder = new PieceDecoder(this.o.quantisation);
  }

  // Gives the per-unit tables back to the pool; the reader is not used afterwards.
  release(): void {
    this.units.release();
  }

  get done(): boolean {
    return this.index >= this.header.frames;
  }

  // Whether the next frame needs a new segment.
  get needsSegment(): boolean {
    return !this.done && this.cursors === null;
  }

  beginSegment(bytes: Uint8Array): void {
    this.cursors = new ColumnSource(bytes, this.names);
    this.segmentColumns.clear();
    this.units.beginSegment(this.cursors);
    this.pieceDecoder.beginSegment(this.cursors);
    if (this.index === 0) this.leadInEvents = this.events(this.header.firstFrame, true);
  }

  // The events just before the chunk (after the first segment began).
  get leadIn(): Uint32Array {
    if (!this.leadInEvents) throw new Error("the chunk's first segment is not read yet");
    return this.leadInEvents;
  }

  // Every unit's pieces as decoded so far (the state a seek starts from).
  heldPieces(): PieceUpdate[] {
    return this.pieceDecoder.held();
  }

  frame(): StreamFrame {
    if (this.done) throw new Error("chunk read past its end");
    const c = this.c;
    this.arena?.reset();
    const index = this.index++;
    const t = index % this.header.segmentFrames;
    const frame = this.header.firstFrame + index;
    const unitCount = c.count();
    const units = this.readUnits(unitCount, t);
    const pieces = this.pieceDecoder.decode(frame, t, c, (n) => this.words(n));
    const projectileHeader: [number, number, number] = [
      c.next("projectile.header"),
      c.next("projectile.header"),
      c.next("projectile.header"),
    ];
    const projectiles = this.slots("projectile", this.o.words.projectile, frame, [1, 14]);
    const events = this.events(frame);
    const featureHeader: [number, number] | null =
      c.count() === 1 ? [c.next("feature.header"), c.next("feature.header")] : null;
    const features = this.slots("feature", this.o.words.feature, frame, [1]);
    const regions = this.regionDecoder.decode(c);
    if (this.index % this.header.segmentFrames === 0) this.cursors = null;
    return {
      frame,
      units,
      unitCount,
      pieces,
      projectileHeader,
      projectiles,
      events,
      featureHeader,
      features,
      regions,
    };
  }

  // A kind's columns of the segment, looked up once: the slot (or
  // event word 0) at 0, then word k at k.
  private columnsOf(kind: string, n: number): PlaneCursor[] {
    let columns = this.segmentColumns.get(kind);
    if (!columns) {
      const c = this.c;
      columns = Array.from({ length: n }, (_, k) =>
        c.column(k === 0 && kind !== "event" ? `${kind}.slot` : `${kind}.w${k}`),
      );
      this.segmentColumns.set(kind, columns);
    }
    return columns;
  }

  // `n` zeroed words: from the arena, or a new array.
  private words(n: number): Uint32Array {
    return this.arena ? this.arena.take(n) : new Uint32Array(n);
  }

  private get c(): ColumnSource {
    if (!this.cursors) throw new Error("the segment of this frame is not given yet");
    return this.cursors;
  }

  private readUnits(count: number, t: number): Uint32Array {
    const w = this.o.words.unit;
    const out = this.words(count * w);
    for (let r = 0; r < count; r++) this.units.decode(t, out, r * w);
    return out;
  }

  private slots(kind: string, n: number, frame: number, frameWords: number[]): SlotWrite[] {
    const c = this.c;
    const count = c.count();
    const out: SlotWrite[] = [];
    if (count === 0) return out;
    const columns = this.columnsOf(kind, n);
    for (let s = 0; s < count; s++) {
      const words = this.words(n);
      const slot = (columns[0] as PlaneCursor).next();
      for (let k = 1; k < n; k++) {
        const stored = (columns[k] as PlaneCursor).next();
        words[k] = frameWords.includes(k) ? (frame - unzigzag(stored)) >>> 0 : stored;
      }
      out.push({ slot, words });
    }
    return out;
  }

  // `kept`: an array of its own, not the arena's (it lives on beyond the frame).
  private events(frame: number, kept = false): Uint32Array {
    const c = this.c;
    const w = this.o.words.event;
    const n = c.count();
    const out = kept ? new Uint32Array(n * w) : this.words(n * w);
    const columns = n > 0 ? this.columnsOf("event", w) : [];
    for (let e = 0; e < n; e++)
      for (let k = 0; k < w; k++) {
        const stored = (columns[k] as PlaneCursor).next();
        out[e * w + k] = k === 0 ? (frame - unzigzag(stored)) >>> 0 : stored;
      }
    return out;
  }
}

// ---- a chunk's bytes in pieces ----

// Takes a chunk's bytes in pieces as they arrive and gives back its header and
// whole segments; holds only the bytes not yet taken, copied into one buffer of
// its own that it reuses (a piece may be a view of a buffer that the next read
// fills again, and a backing store is freed only when a major collection runs:
// a buffer per piece, and one more where a segment spans pieces, were garbage).
// A segment is valid until the next push.
export class ChunkSplitter {
  private bytes = new Uint8Array(0); // the bytes pushed and not taken are [start, end)
  private start = 0;
  private end = 0;
  private headerWords: Uint32Array | null = null;

  push(piece: Uint8Array): void {
    if (piece.length === 0) return;
    this.makeRoom(piece.length);
    this.bytes.set(piece, this.end);
    this.end += piece.length;
  }

  get buffered(): number {
    return this.end - this.start;
  }

  // The header's words, once they are there.
  header(): Uint32Array | null {
    if (this.headerWords) return this.headerWords;
    const n = this.peekWord();
    if (n === null || this.buffered < 4 + 4 * n) return null;
    const at = this.start + 4;
    this.headerWords = new Uint32Array(this.bytes.slice(at, at + 4 * n).buffer);
    this.start += 4 + 4 * n;
    return this.headerWords;
  }

  // The next segment's bytes, once all of them are there.
  segment(): Uint8Array | null {
    if (!this.header()) return null;
    const n = this.peekWord();
    if (n === null || this.buffered < 4 + n) return null;
    const out = this.bytes.subarray(this.start + 4, this.start + 4 + n);
    this.start += 4 + n;
    return out;
  }

  private peekWord(): number | null {
    if (this.buffered < 4) return null;
    const b = this.bytes;
    const at = this.start;
    return (
      ((b[at] as number) |
        ((b[at + 1] as number) << 8) |
        ((b[at + 2] as number) << 16) |
        ((b[at + 3] as number) << 24)) >>>
      0
    );
  }

  // Room for `more` bytes after `end`: the bytes held move to the front, or to a larger buffer.
  private makeRoom(more: number): void {
    if (this.end + more <= this.bytes.length) return;
    const held = this.end - this.start;
    const target =
      held + more <= this.bytes.length
        ? this.bytes
        : new Uint8Array(Math.max(held + more, this.bytes.length * 2));
    target.set(this.bytes.subarray(this.start, this.end), 0);
    this.bytes = target;
    this.start = 0;
    this.end = held;
  }
}
