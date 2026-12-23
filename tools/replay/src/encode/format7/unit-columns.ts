// The lives of a chunk's units as columns (what they mean: docs/recorded-stream-7.md).
import {
  Flags,
  FRACTION_SCALE,
  UnitRecord,
} from "../../../../../renderer/ts/scene/dist/interface.js";
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  anglesOf,
  type Quaternion,
} from "../../../../../renderer/ts/stream/src/format7/heading.ts";
import { type LogEntry, writeLog } from "../../../../../renderer/ts/stream/src/format7/log.ts";
import { CONDITION, MOVE, STATES } from "../../../../../renderer/ts/stream/src/format7/units.ts";
import type { Approximation } from "./approximation.ts";
import type { Life } from "./lives.ts";
import { putSteady } from "./steady.ts";

const WORDS = UnitRecord.bytes / 4;
const W = {
  packed: UnitRecord.unitDefId / 4,
  place: UnitRecord.x / 4,
  orientation: UnitRecord.orientation / 4,
  fractions: UnitRecord.health / 4,
};
const FULL = FRACTION_SCALE;

const low = (w: number) => (w << 16) >> 16;

function quaternionIn(records: Uint32Array, at: number): Quaternion {
  const [a, b] = [records[at] as number, records[at + 1] as number];
  return [low(a), a >> 16, low(b), b >> 16];
}

/** Heading and tilts in every frame, in turns; the heading goes on past a whole turn. */
function anglesIn(records: Uint32Array, frames: number): Float64Array[] {
  const out = [0, 1, 2].map(() => new Float64Array(frames));
  let angles = [0, 0, 0];
  for (let t = 0; t < frames; t++) {
    const at = t * WORDS + W.orientation;
    if (t === 0 || changes(records, at)) {
      const [heading, x, z] = anglesOf(quaternionIn(records, at));
      const before = angles[0] as number;
      angles = [t === 0 ? heading : heading - Math.round(heading - before), x, z];
    }
    for (let k = 0; k < 3; k++) (out[k] as Float64Array)[t] = angles[k] as number;
  }
  return out;
}

const changes = (records: Uint32Array, at: number) =>
  records[at] !== records[at - WORDS] || records[at + 1] !== records[at + 1 - WORDS];

/** Nothing stays nothing, a sliver is never nothing, and all stays all. */
function fractionIn(step: number, v: number): number {
  return v === 0 ? 0 : Math.max(1, Math.round(v / FULL / step));
}

function movesOf(life: Life, a: Approximation): Float64Array[] {
  const floats = new Float32Array(
    life.records.buffer,
    life.records.byteOffset,
    life.records.length,
  );
  const places = [0, 1, 2].map((k) =>
    Float64Array.from({ length: life.frames }, (_, t) =>
      Math.round((floats[t * WORDS + W.place + k] as number) / a.place),
    ),
  );
  const angles = anglesIn(life.records, life.frames);
  return [...places, ...angles.map((c) => c.map((v) => Math.round(v / a.turn)))];
}

const conditionsOf = (life: Life, a: Approximation): Float64Array[] =>
  [0, 16].map((shift) =>
    Float64Array.from({ length: life.frames }, (_, t) =>
      fractionIn(
        a.fraction,
        ((life.records[t * WORDS + W.fractions] as number) >>> shift) & 0xffff,
      ),
    ),
  );

const packedIn = (life: Life, t: number) => life.records[t * WORDS + W.packed] as number;

/** What changes seldom: a column of first values (none if all are 0) and a log of the changes. */
function putSeldom(
  c: ColumnWriter,
  name: string,
  lives: Life[],
  valueIn: (life: Life, t: number) => number,
): void {
  const entries: LogEntry[] = [];
  const first = lives.map((life, row) => {
    let before = valueIn(life, 0);
    for (let t = 1; t < life.frames; t++) {
      const value = valueIn(life, t);
      if (value !== before) entries.push({ frame: life.from + t, row, value });
      before = value;
    }
    return valueIn(life, 0);
  });
  if (first.some((value) => value !== 0)) c.put(name, first);
  writeLog(c, name, entries);
}

const flagIn = (life: Life, t: number, flag: number) => ((packedIn(life, t) >>> 24) & flag) !== 0;

/** @param frames the chunk's */
export function putUnits(c: ColumnWriter, lives: Life[], a: Approximation, frames: number): void {
  const each = (of: (life: Life) => number) => lives.map(of);
  c.put(
    "unit.id",
    each((l) => l.id),
  );
  c.put(
    "unit.type",
    each((l) => l.type),
  );
  c.put(
    "unit.pieces",
    each((l) => l.pieces),
  );
  c.put(
    "unit.made",
    each((l) => (flagIn(l, 0, Flags.Created) || l.from > 0 ? l.from + 1 : 0)),
  );
  c.put(
    "unit.gone",
    each((l) => (goneIn(l, frames) ? l.from + l.frames : 0)),
  );
  putSeldom(c, "unit.team", lives, (l, t) => (packedIn(l, t) >>> 16) & 0xff);
  for (const [name, flag] of STATES)
    putSeldom(c, `unit.${name}`, lives, (l, t) => (flagIn(l, t, flag) ? 1 : 0));
  putSteady(
    c,
    "unit",
    "move",
    MOVE,
    lives.map((l) => ({ from: l.from, courses: movesOf(l, a) })),
  );
  const conditions = lives.map((l) => ({ from: l.from, courses: conditionsOf(l, a) }));
  putSteady(c, "unit", "condition", CONDITION, conditions);
}

const goneIn = (l: Life, frames: number): boolean =>
  l.from + l.frames < frames || flagIn(l, l.frames - 1, Flags.Destroyed);
