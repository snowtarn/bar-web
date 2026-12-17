import assert from "node:assert/strict";
import { test } from "node:test";
import { ArrayPool } from "../decode/array-pool.ts";
import { FrameArena } from "../decode/frame-arena.ts";
import {
  type ChunkOptions,
  ChunkReader,
  ChunkSplitter,
  encodeChunk,
  parseChunkHeader,
  type SourceFrame,
  type StreamFrame,
  StreamState,
} from "./chunk.ts";
import { LOSSLESS } from "./quantise.ts";

// A whole chunk at once: its frames and the events just before it.
function decodeChunk(bytes: Uint8Array): { leadIn: Uint32Array; frames: StreamFrame[] } {
  const splitter = new ChunkSplitter();
  splitter.push(bytes);
  const reader = new ChunkReader(parseChunkHeader(splitter.header() as Uint32Array));
  const frames: StreamFrame[] = [];
  while (!reader.done) {
    if (reader.needsSegment) reader.beginSegment(splitter.segment() as Uint8Array);
    frames.push(reader.frame());
  }
  return { leadIn: reader.leadIn, frames };
}

const WORDS = { unit: 8, piece: 4, projectile: 16, event: 12, feature: 8 };
const OPTIONS: ChunkOptions = { quantisation: LOSSLESS, words: WORDS };
const FULL: ChunkOptions = {
  ...OPTIONS,
  quantisation: { ...LOSSLESS, positionScale: 16, orientationDrop: 4, fractionDrop: 6 },
};

const bits = (x: number) => new Uint32Array(Float32Array.of(x).buffer)[0] as number;
const float = (b: number) => new Float32Array(Uint32Array.of(b).buffer)[0] as number;

// A unit record: id, definition 3, flags, position x, then fixed words.
function unit(id: number, x: number, flags = 0, q = 0, health = 0xffff): number[] {
  return [
    id,
    3 | (flags << 24),
    bits(x),
    bits(10),
    bits(20),
    q,
    32767 << 16,
    health | (0xffff << 16),
  ];
}

function frame(n: number, units: number[][], extra: Partial<SourceFrame> = {}): SourceFrame {
  return {
    frame: n,
    unitCount: units.length,
    units: Uint32Array.from(units.flat()),
    pieces: [],
    projectileHeader: Uint32Array.of(0, 16, 64, 32, 0, 0, 0, 0),
    projectiles: [],
    events: new Uint32Array(0),
    featureHeader: null,
    features: [],
    regions: [],
    ...extra,
  };
}

const roundTrip = (frames: SourceFrame[], o = OPTIONS) =>
  decodeChunk(encodeChunk(frames, new StreamState(new Map()), o)).frames;

test("unit records come back exactly when lossless", () => {
  const frames = [
    frame(100, [unit(1, 8, 1), unit(2, 16, 1)]),
    frame(101, [unit(1, 9), unit(2, 16)]),
    frame(102, [unit(1, 10), unit(2, 16, 2)]),
  ];
  const decoded = roundTrip(frames);
  assert.deepEqual(
    decoded.map((f) => [f.frame, Array.from(f.units)]),
    frames.map((f) => [f.frame, Array.from(f.units)]),
  );
});

test("quantised units come back within their steps", () => {
  const decoded = roundTrip(
    [frame(5, [unit(1, 8.01, 1, 1000, 30000)]), frame(6, [unit(1, 8.52, 0, 1001, 29999)])],
    FULL,
  );
  const u = decoded[1]?.units as Uint32Array;
  assert.ok(Math.abs(float(u[2] as number) - 8.52) <= 1 / 32);
  assert.ok(Math.abs(((u[5] as number) & 0xffff) - 1001) <= 8);
  assert.ok(Math.abs(((u[7] as number) & 0xffff) - 29999) <= 32);
  assert.equal((u[7] as number) >>> 16, 0xffff);
});

test("a unit's id used again after its last record starts afresh", () => {
  const frames = [
    frame(0, [unit(7, 100, 1)]),
    frame(1, [unit(7, 101, 2)]),
    frame(2, [unit(7, 5, 1)]),
    frame(3, [unit(7, 5)]),
  ];
  assert.deepEqual(
    roundTrip(frames).map((f) => Array.from(f.units)),
    frames.map((f) => Array.from(f.units)),
  );
});

test("pieces come back whole, with only changed records stored", () => {
  const entry = (n: number) => Uint32Array.of(2, n, 0, 3 | (3 << 16));
  const frames = [
    frame(10, [unit(1, 8)], {
      pieces: [
        { id: 1, entry: entry(10), records: Uint32Array.of(1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0) },
      ],
    }),
    frame(11, [unit(1, 8)], {
      pieces: [
        { id: 1, entry: entry(11), records: Uint32Array.of(1, 2, 3, 0, 4, 5, 60, 0, 7, 8, 9, 1) },
      ],
    }),
  ];
  const decoded = roundTrip(frames);
  assert.deepEqual(
    Array.from(decoded[1]?.pieces[0]?.records ?? []),
    Array.from(frames[1]?.pieces[0]?.records ?? []),
  );
  assert.equal(decoded[1]?.pieces[0]?.entryFrame, 11);
});

test("projectiles, events and features come back exactly", () => {
  const shot = Uint32Array.from({ length: 16 }, (_, k) =>
    k === 1 || k === 14 ? 20 : k === 15 ? 1 : k * 7,
  );
  const events = Uint32Array.from({ length: 24 }, (_, k) => (k % 12 === 0 ? 19 : k));
  const feature = Uint32Array.of(0, 20, 5 | (1 << 24), bits(1), bits(2), bits(3), 0, 32767 << 16);
  const decoded = roundTrip([
    frame(20, [], {
      projectiles: [{ slot: 3, words: shot }],
      projectileHeader: Uint32Array.of(4, 16, 64, 32, 1, 0, 0, 0),
      events,
      featureHeader: Uint32Array.of(16, 32, 32, 1, 9),
      features: [{ slot: 2, words: feature }],
    }),
  ])[0];
  assert.deepEqual(
    Array.from(decoded?.projectiles[0]?.words.subarray(1) ?? []),
    Array.from(shot.subarray(1)),
  );
  assert.deepEqual(decoded?.projectileHeader, [4, 1, 0]);
  assert.deepEqual(Array.from(decoded?.events ?? []), Array.from(events));
  assert.deepEqual(decoded?.featureHeader, [1, 9]);
  assert.deepEqual(
    Array.from(decoded?.features[0]?.words.subarray(1) ?? []),
    Array.from(feature.subarray(1)),
  );
});

test("a chunk starts with the projectiles still in flight and the features changed since the start", () => {
  const state = new StreamState(new Map([[0, Uint32Array.of(0, 0, 1, 0, 0, 0, 0, 0)]]));
  const shot = Uint32Array.from({ length: 16 }, (_, k) => (k === 15 ? 1 : 0));
  const wreck = Uint32Array.of(0, 3, 2, 0, 0, 0, 0, 0);
  encodeChunk(
    [
      frame(1, [], {
        projectiles: [{ slot: 5, words: shot }],
        features: [{ slot: 1, words: wreck }],
      }),
    ],
    state,
    OPTIONS,
  );
  const next = decodeChunk(encodeChunk([frame(2, [])], state, OPTIONS)).frames[0];
  assert.deepEqual(
    next?.projectiles.map((s) => s.slot),
    [5],
  );
  assert.deepEqual(
    next?.features.map((s) => s.slot),
    [1],
  );
});

test("a chunk carries the events of the frames just before it", () => {
  const state = new StreamState(new Map());
  const event = (n: number) =>
    Uint32Array.from({ length: 12 }, (_, k) => (k === 0 ? n : k === 1 ? 1 : 7));
  const frames = [frame(100, [], { events: event(100) }), frame(101, [], { events: event(101) })];
  encodeChunk(frames, state, OPTIONS);
  const next = decodeChunk(encodeChunk([frame(102, [])], state, OPTIONS));
  assert.deepEqual(
    Array.from({ length: next.leadIn.length / 12 }, (_, i) => next.leadIn[i * 12]),
    [100, 101],
  );
  assert.equal(next.frames[0]?.events.length, 0);
});

// A team state table (region 1): an 8-word header with 2 records of 16 words.
const teams = (metal: number) =>
  Uint32Array.from({ length: 8 + 32 }, (_, k) =>
    k === 2 ? 2 : k < 8 ? k : k % 16 === 10 ? bits(metal + k) : k,
  );

test("regions come back as they were written, and a chunk starts with every region's last words", () => {
  const state = new StreamState(new Map());
  const first = roundTripWith(state, [
    frame(1, [], { regions: [{ region: 1, words: teams(100) }] }),
    frame(2, [], { regions: [{ region: 1, words: teams(90) }] }),
  ]);
  assert.deepEqual(Array.from(first[1]?.regions[0]?.words ?? []), Array.from(teams(90)));
  const next = roundTripWith(state, [frame(3, [])]);
  assert.deepEqual(
    next[0]?.regions.map((r) => [r.region, Array.from(r.words)]),
    [[1, Array.from(teams(90))]],
  );
});

function roundTripWith(state: StreamState, frames: SourceFrame[], o = OPTIONS) {
  return decodeChunk(encodeChunk(frames, state, o)).frames;
}

test("a chunk of several segments decodes frame by frame from small pieces of its bytes", () => {
  const frames = Array.from({ length: 70 }, (_, i) => frame(i, [unit(1, i), unit(2, 2 * i)]));
  const bytes = encodeChunk(frames, new StreamState(new Map()), { ...OPTIONS, segmentFrames: 30 });
  const splitter = new ChunkSplitter();
  let at = 0;
  const feed = () => {
    splitter.push(bytes.subarray(at, at + 7));
    at += 7;
  };
  while (!splitter.header()) feed();
  const reader = new ChunkReader(parseChunkHeader(splitter.header() as Uint32Array));
  const xs: number[] = [];
  let segments = 0;
  while (!reader.done) {
    if (reader.needsSegment) {
      let segment = splitter.segment();
      while (!segment) {
        feed();
        segment = splitter.segment();
      }
      reader.beginSegment(segment);
      segments++;
    }
    xs.push(float(reader.frame().units[2] as number));
  }
  assert.equal(segments, 3);
  assert.deepEqual(
    xs,
    frames.map((_, i) => i),
  );
  assert.ok(splitter.buffered < 8);
});

// Decodes the chunk frame by frame, as the decoder does: each frame is copied before the next is read.
function decodeSequentially(bytes: Uint8Array, pool?: ArrayPool, arena?: FrameArena) {
  const splitter = new ChunkSplitter();
  splitter.push(bytes);
  const reader = new ChunkReader(parseChunkHeader(splitter.header() as Uint32Array), pool, arena);
  const out: unknown[] = [];
  while (!reader.done) {
    if (reader.needsSegment) reader.beginSegment(splitter.segment() as Uint8Array);
    const f = reader.frame();
    out.push(
      JSON.parse(
        JSON.stringify(f, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v)),
      ),
    );
  }
  reader.release();
  return out;
}

test("a reader on an arena and a pool gives the same frames as one on plain arrays", () => {
  const frames = Array.from({ length: 40 }, (_, i) =>
    frame(i, [unit(1, i), unit(300 + (i % 3), 2 * i)], {
      projectiles: [
        { slot: 2, words: Uint32Array.from({ length: 16 }, (_, k) => (k === 15 ? 1 : i)) },
      ],
      events: Uint32Array.from({ length: 12 }, (_, k) => i + k),
    }),
  );
  const bytes = encodeChunk(frames, new StreamState(new Map()), { ...OPTIONS, segmentFrames: 16 });
  const pool = new ArrayPool();
  const plain = decodeSequentially(bytes);
  assert.deepEqual(decodeSequentially(bytes, pool, new FrameArena()), plain);
  assert.deepEqual(
    decodeSequentially(bytes, pool, new FrameArena()),
    plain,
    "with the pool's arrays reused",
  );
  assert.ok(pool.pooledBytes > 0);
});

test("a splitter keeps what it was given when the piece's buffer is filled again", () => {
  const frames = Array.from({ length: 40 }, (_, i) => frame(i, [unit(1, i), unit(2, 2 * i)]));
  const bytes = encodeChunk(frames, new StreamState(new Map()), { ...OPTIONS, segmentFrames: 16 });
  const splitter = new ChunkSplitter();
  const piece = new Uint8Array(11); // one buffer, read into again and again
  for (let at = 0; at < bytes.length; at += piece.length) {
    piece.fill(0xee);
    const n = Math.min(piece.length, bytes.length - at);
    piece.set(bytes.subarray(at, at + n));
    splitter.push(piece.subarray(0, n));
  }
  const reader = new ChunkReader(parseChunkHeader(splitter.header() as Uint32Array));
  const xs: number[] = [];
  while (!reader.done) {
    if (reader.needsSegment) reader.beginSegment(splitter.segment() as Uint8Array);
    xs.push(float(reader.frame().units[2] as number));
  }
  assert.deepEqual(
    xs,
    frames.map((_, i) => i),
  );
});
