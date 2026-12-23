// The pieces of a chunk's units as columns: each piece's pose in its unit's first frame, and in
// the frames where the straight lines between end (lines.ts).
import {
  PIECE_ANGLE_STEP,
  PIECE_TRANSLATION_STEP,
} from "../../../../../renderer/ts/scene/dist/interface.js";
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { type LogEntry, writeLog } from "../../../../../renderer/ts/stream/src/format7/log.ts";
import { POSE, pieceRowsOf } from "../../../../../renderer/ts/stream/src/format7/pieces.ts";
import { SeriesWriter } from "../../../../../renderer/ts/stream/src/format7/series.ts";
import type { Approximation } from "./approximation.ts";
import { type Sample, samplesOf } from "./lines.ts";
import type { Life } from "./lives.ts";

const WORDS = 4;
const FLAGS = 3;
const TURN = 65536;
const TURN_UNIT = PIECE_ANGLE_STEP / (2 * Math.PI); // turns
const isTurn = (k: number) => k >= 3;

interface Row {
  life: Life;
  at: number; // the piece's first word in the unit's records
}

function rowsOf(lives: Life[]): Row[] {
  const types = Uint32Array.from(lives, (l) => l.type);
  const { first, stride, count } = pieceRowsOf(
    types,
    Uint32Array.from(lives, (l) => l.pieces),
  );
  const rows = new Array<Row>(count);
  lives.forEach((life, i) => {
    for (let p = 0; p < life.pieces; p++)
      rows[(first[i] as number) + p * (stride[i] as number)] = { life, at: p * WORDS };
  });
  return rows;
}

/** The k-th of a record's six signed halves. */
function partIn(records: Uint32Array, at: number, k: number): number {
  const word = records[at + (k >> 1)] as number;
  return k & 1 ? (word | 0) >> 16 : (word << 16) >> 16;
}

/** How the poses are rounded: from the interface's units to steps. */
class Grid {
  readonly perStep: number[]; // units
  readonly within: number[]; // steps

  constructor(a: Approximation) {
    const kept = POSE.map((_, k) => (isTurn(k) ? a.pieceTurn : a.pieceOffset));
    this.perStep = kept.map((v, k) => v.step / (isTurn(k) ? TURN_UNIT : PIECE_TRANSLATION_STEP));
    this.within = kept.map((v) => v.within / v.step);
  }
}

/** A part's course over the life in units, a turn going on past a whole one; null if it stays. */
function courseOf({ life, at }: Row, k: number): Float64Array | null {
  const first = partIn((life.poses[0] as Life["poses"][number]).records, at, k);
  if (life.poses.every((p) => partIn(p.records, at, k) === first)) return null;
  const out = new Float64Array(life.frames);
  let value = first;
  life.poses.forEach((pose, i) => {
    const change = partIn(pose.records, at, k) - value;
    value += isTurn(k) ? change - Math.round(change / TURN) * TURN : change;
    out.fill(value, pose.t, life.poses[i + 1]?.t);
  });
  return out;
}

/** Adds the row's changes to the series. */
function putLines(series: SeriesWriter, row: Row, grid: Grid): void {
  series.row();
  const moving = POSE.map((_, k) => k).flatMap((k) => {
    const course = courseOf(row, k);
    return course ? [{ k, course: course.map((v) => v / (grid.perStep[k] as number)) }] : [];
  });
  if (moving.length === 0) return;
  const samples = samplesOf(
    moving.map((m) => m.course),
    moving.map((m) => grid.within[m.k] as number),
  );
  const values = POSE.map(() => 0);
  for (let i = 1; i < samples.length; i++) {
    const [before, now] = [samples[i - 1], samples[i]] as [Sample, Sample];
    let changed = 0;
    moving.forEach(({ k }, j) => {
      values[k] = (now.values[j] as number) - (before.values[j] as number);
      if (values[k] !== 0) changed |= 1 << k;
    });
    series.change(row.life.from + now.t, changed, values);
  }
}

function putFlags(c: ColumnWriter, rows: Row[]): void {
  const entries: LogEntry[] = [];
  const flagsIn = (r: Row, i: number) => r.life.poses[i]?.records[r.at + FLAGS] as number;
  rows.forEach((r, row) => {
    for (let i = 1; i < r.life.poses.length; i++) {
      const value = flagsIn(r, i);
      if (value === flagsIn(r, i - 1)) continue;
      entries.push({ frame: r.life.from + (r.life.poses[i]?.t as number), row, value });
    }
  });
  c.put(
    "piece.flags",
    rows.map((r) => flagsIn(r, 0)),
  );
  writeLog(c, "piece.flags", entries);
}

export function putPieces(c: ColumnWriter, lives: Life[], a: Approximation): void {
  const rows = rowsOf(lives);
  const grid = new Grid(a);
  POSE.forEach((name, k) => {
    const first = (r: Row) => partIn(r.life.poses[0]?.records as Uint32Array, r.at, k);
    c.put(
      `piece.${name}`,
      rows.map((r) => Math.round(first(r) / (grid.perStep[k] as number))),
    );
  });
  const series = new SeriesWriter(POSE);
  for (const r of rows) putLines(series, r, grid);
  series.finish(c, "piece.pose");
  putFlags(c, rows);
}
