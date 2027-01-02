// The players' cursors and clicks as a recording's side track, made from a
// replay file's messages (player/data/replay-messages.mjs) by the pipeline
// (tools/replay/src/publish/cli/cursors.ts) and read by the watch page; the engine
// viewer builds the same parts in the page from the replay file it has.
//
//   cursors/index.json      {format, version, perSecond, partFrames, lastFrame,
//                            players: [player numbers], samples, clicks,
//                            parts: [{file, firstFrame, frames, bytes, sha256}]}
//   cursors/NNNN.bin.br     one part per PART_FRAMES of game time (Brotli)
//
// A part (before compression): u8 version, varint player count; per player u8
// number, varint sample count, varint click count; then per player its columns:
// sample frames, xs and zs, click frames, kinds, xs and zs. A column of frames
// starts with the first frame's signed offset from the part's first frame, then
// varint steps; a column of places is signed varint steps from 0. A part holds
// each player's last sample before it and first sample after it, so that a part
// read alone draws its whole stretch.

import { ByteReader, ByteWriter } from "./bytes.mjs";

export const TRACK_FORMAT = "bar-replay-cursors";
export const TRACK_VERSION = 1;
const PART_VERSION = 1;
export const PART_FRAMES = 1920; // 64 s of game time
export const TRACK_DIR = "cursors";
export const INDEX_FILE = `${TRACK_DIR}/index.json`;

// What a click was: the order given at a place (by BAR's colours of orders), or a map mark.
export const Click = {
  Other: 0,
  Move: 1,
  Fight: 2,
  Patrol: 3,
  Attack: 4,
  Build: 5,
  Repair: 6,
  Reclaim: 7,
  Mark: 8,
};

// Engine and BAR command ids (rts/Sim/Units/CommandAI/Command.h, modules/customcommands.lua).
const CLICK_BY_COMMAND = new Map([
  [10, Click.Move],
  [15, Click.Patrol],
  [16, Click.Fight],
  [20, Click.Attack], // attack
  [21, Click.Attack], // area attack
  [105, Click.Attack], // manual fire
  [39954, Click.Attack], // BAR's area attack on the ground
  [34923, Click.Attack], // BAR's set target
  [40, Click.Repair],
  [110, Click.Repair], // restore
  [125, Click.Repair], // resurrect
  [130, Click.Repair], // capture
  [90, Click.Reclaim],
]);

export function clickOf(command) {
  if (command < 0) return Click.Build;
  return CLICK_BY_COMMAND.get(command) ?? Click.Other;
}

// Per player number: {samples: [[frame, x, z]], clicks: [[frame, kind, x, z]]}, in frame order.
export function playerSeries(messages) {
  const series = new Map();
  const of = (player) => {
    if (!series.has(player)) series.set(player, { samples: [], clicks: [] });
    return series.get(player);
  };
  const c = messages.cursors;
  for (let i = 0; i < c.length; i += 4) of(c[i + 1]).samples.push([c[i], c[i + 2], c[i + 3]]);
  for (const m of messages.commands)
    of(m.player).clicks.push([m.frame, clickOf(m.command), Math.round(m.x), Math.round(m.z)]);
  for (const m of messages.marks) of(m.player).clicks.push([m.frame, Click.Mark, m.x, m.z]);
  for (const s of series.values()) s.clicks.sort((a, b) => a[0] - b[0]);
  return new Map([...series].sort((a, b) => a[0] - b[0]));
}

// The first index of rows (in frame order) at or after `frame`.
function firstAtOrAfter(rows, frame) {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][0] < frame) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// The samples a part from `first` to `end` (exclusive) holds: those inside, the last before, the first after.
export function samplesFor(samples, first, end) {
  const from = Math.max(0, firstAtOrAfter(samples, first) - 1);
  return samples.slice(from, firstAtOrAfter(samples, end) + 1);
}

// The parts of a whole replay: [{firstFrame, frames, players: [{player, samples, clicks}]}].
export function trackParts(series, lastFrame, partFrames = PART_FRAMES) {
  const parts = [];
  for (let first = 0; first <= lastFrame; first += partFrames) {
    const end = first + partFrames;
    const players = [];
    for (const [player, s] of series) {
      const samples = samplesFor(s.samples, first, end);
      const clicks = s.clicks.slice(firstAtOrAfter(s.clicks, first), firstAtOrAfter(s.clicks, end));
      if (samples.length > 0 || clicks.length > 0) players.push({ player, samples, clicks });
    }
    parts.push({ firstFrame: first, frames: Math.min(partFrames, lastFrame + 1 - first), players });
  }
  return parts;
}

const column = (rows, i) => rows.map((row) => row[i]);

function writeFrames(w, frames, first) {
  for (let i = 0; i < frames.length; i++)
    if (i === 0) w.signed(frames[i] - first);
    else w.varint(frames[i] - frames[i - 1]);
}

function writeSteps(w, values) {
  for (let i = 0; i < values.length; i++) w.signed(values[i] - (i === 0 ? 0 : values[i - 1]));
}

export function encodePart(part) {
  const w = new ByteWriter();
  w.u8(PART_VERSION);
  w.varint(part.players.length);
  for (const p of part.players) {
    w.u8(p.player);
    w.varint(p.samples.length);
    w.varint(p.clicks.length);
  }
  for (const { samples, clicks } of part.players) {
    writeFrames(w, column(samples, 0), part.firstFrame);
    writeSteps(w, column(samples, 1));
    writeSteps(w, column(samples, 2));
    writeFrames(w, column(clicks, 0), part.firstFrame);
    for (const kind of column(clicks, 1)) w.u8(kind);
    writeSteps(w, column(clicks, 2));
    writeSteps(w, column(clicks, 3));
  }
  return w.finish();
}

function readFrames(r, count, first) {
  const out = new Int32Array(count);
  for (let i = 0; i < count; i++) out[i] = i === 0 ? first + r.signed() : out[i - 1] + r.varint();
  return out;
}

function readSteps(r, count) {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = (i === 0 ? 0 : out[i - 1]) + r.signed();
  return out;
}

// Every count stands for at least one byte each: a wrong one is not made room for.
function countOf(r) {
  const count = r.varint();
  if (count > r.bytes.length)
    throw new Error(`a cursor part of ${r.bytes.length} bytes says ${count}`);
  return count;
}

// A part's bytes as typed arrays: {firstFrame, players: [{player, frames, xs, zs,
// clickFrames, clickKinds, clickXs, clickZs}]}.
export function decodePart(bytes, firstFrame) {
  const r = new ByteReader(bytes);
  const version = r.u8();
  if (version !== PART_VERSION) throw new Error(`cursor part version ${version} is not read here`);
  const heads = Array.from({ length: countOf(r) }, () => [r.u8(), countOf(r), countOf(r)]);
  const players = heads.map(([player, samples, clicks]) => ({
    player,
    frames: readFrames(r, samples, firstFrame),
    xs: readSteps(r, samples),
    zs: readSteps(r, samples),
    clickFrames: readFrames(r, clicks, firstFrame),
    clickKinds: Uint8Array.from({ length: clicks }, () => r.u8()),
    clickXs: readSteps(r, clicks),
    clickZs: readSteps(r, clicks),
  }));
  if (!r.done) throw new Error("a cursor part has bytes after its last column");
  return { firstFrame, players };
}

// The index of a track: what index.json holds but the parts' stored bytes and hashes.
export function trackIndex(series, lastFrame, parts, partFrames = PART_FRAMES) {
  let samples = 0;
  let clicks = 0;
  for (const s of series.values()) {
    samples += s.samples.length;
    clicks += s.clicks.length;
  }
  return {
    format: TRACK_FORMAT,
    version: TRACK_VERSION,
    perSecond: 30,
    partFrames,
    lastFrame,
    players: [...series.keys()],
    samples,
    clicks,
    parts: parts.map((p, k) => ({ file: partFile(k), firstFrame: p.firstFrame, frames: p.frames })),
  };
}

// A whole track from decoded messages (player/data/replay-messages.mjs): {index, parts}.
export function buildTrack(messages, lastFrame, partFrames = PART_FRAMES) {
  const series = playerSeries(messages);
  const parts = trackParts(series, lastFrame, partFrames);
  return { index: trackIndex(series, lastFrame, parts, partFrames), parts };
}

// A part as decodePart gives it, from the part itself (the engine viewer, which has no bytes).
export function partArrays(part) {
  return {
    firstFrame: part.firstFrame,
    players: part.players.map(({ player, samples, clicks }) => ({
      player,
      frames: Int32Array.from(column(samples, 0)),
      xs: Float32Array.from(column(samples, 1)),
      zs: Float32Array.from(column(samples, 2)),
      clickFrames: Int32Array.from(column(clicks, 0)),
      clickKinds: Uint8Array.from(column(clicks, 1)),
      clickXs: Float32Array.from(column(clicks, 2)),
      clickZs: Float32Array.from(column(clicks, 3)),
    })),
  };
}

export function partFile(index) {
  return `${TRACK_DIR}/${String(index).padStart(4, "0")}.bin.br`;
}
