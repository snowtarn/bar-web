// The pieces of a chunk's units. A row is a piece of a unit's life (units.ts): the lives of one type
// with as many pieces lie together, first all their first pieces, then all their second ones. A
// piece's place and turn relative to its parent are given in some frames (samples), with a straight
// line between; what is stored of a sample is its difference from the one before, the first being
// the row's own values.
import {
  PIECE_ANGLE_STEP,
  PIECE_TRANSLATION_STEP,
  PieceRecord,
} from "../../../scene/dist/interface.js";
import type { PieceUpdate } from "../format/frame.ts";
import type { ColumnReader } from "./columns.ts";
import { atMost, MAX_ROWS } from "./limits.ts";
import { LogReader } from "./log.ts";
import { SeriesReader } from "./series.ts";
import type { UnitsReader } from "./units.ts";

/** By their bits in `piece.pose.fields`: the list only grows. */
export const POSE = ["x", "y", "z", "turnX", "turnY", "turnZ"];
const OFFSETS = 3; // the first ones are offsets in elmos, the others turns
const FIELDS = POSE.length;

const WORDS = PieceRecord.bytes / 4;
const FLAGS = PieceRecord.flags / 4;
const TURN_UNITS = (2 * Math.PI) / PIECE_ANGLE_STEP;

/** Each life's first row, and how far its rows are apart. */
export interface PieceRows {
  first: Uint32Array;
  stride: Uint32Array;
  count: number;
}

export function pieceRowsOf(types: Uint32Array, counts: Uint32Array): PieceRows {
  const out = {
    first: new Uint32Array(types.length),
    stride: new Uint32Array(types.length),
    count: 0,
  };
  for (let from = 0; from < types.length; ) {
    let to = from + 1;
    while (to < types.length && types[to] === types[from] && counts[to] === counts[from]) to++;
    for (let life = from; life < to; life++) {
      out.first[life] = out.count + life - from;
      out.stride[life] = to - from;
    }
    out.count += (to - from) * (counts[from] as number);
    from = to;
  }
  return out;
}

/** The lines of the rows that move: where each is on its way from one sample to the next. */
class Lines {
  readonly rows: Uint32Array;
  private readonly series: SeriesReader;
  private readonly since: Int16Array; // the frame of the sample before
  private readonly until: Int16Array; // of the next one, -1 after the last
  private readonly values: Float64Array; // at `since`, FIELDS a row
  private readonly ways: Float64Array; // from there to `until`

  constructor(c: ColumnReader, start: (row: number, field: number) => number, born: Int16Array) {
    this.series = new SeriesReader(c, "piece.pose", POSE);
    this.rows = this.series.rows;
    const n = this.rows.length;
    this.since = Int16Array.from(this.rows, (row) => born[row] as number);
    this.until = new Int16Array(n);
    this.values = Float64Array.from({ length: n * FIELDS }, (_, i) =>
      start(this.rows[Math.floor(i / FIELDS)] as number, i % FIELDS),
    );
    this.ways = new Float64Array(n * FIELDS);
    for (let i = 0; i < n; i++) this.aim(i);
  }

  /** Whether the i-th row is on a line in frame `t`; then `at` says where. */
  moves(i: number, t: number): boolean {
    return this.until[i] !== -1 && t > (this.since[i] as number);
  }

  /** The row's values in frame `t` (the frames in order), in steps. */
  at(i: number, t: number, out: Float64Array): void {
    const at = i * FIELDS;
    const [since, until] = [this.since[i] as number, this.until[i] as number];
    const part = (t - since) / (until - since);
    for (let k = 0; k < FIELDS; k++)
      out[k] = (this.values[at + k] as number) + part * (this.ways[at + k] as number);
    if (t === until) this.arrive(i, out);
  }

  private arrive(i: number, values: Float64Array): void {
    this.values.set(values, i * FIELDS);
    this.since[i] = this.until[i] as number;
    this.aim(i);
  }

  private aim(i: number): void {
    const at = i * FIELDS;
    this.until[i] = this.series.nextTime(i);
    if (this.until[i] === -1) return;
    this.ways.fill(0, at, at + FIELDS);
    this.series.take(i, (field, value) => {
      this.ways[at + field] = value | 0;
    });
  }
}

export class PiecesReader {
  private readonly units: UnitsReader;
  private readonly counts: Uint32Array;
  private readonly starts: Uint32Array; // each life's first record in `records`, in words
  private readonly records: Uint32Array;
  private readonly lifeOf: Uint32Array; // by row
  private readonly wordOf: Uint32Array; // a row's record in `records`
  private readonly lines: Lines;
  private readonly hidden: LogReader;
  private readonly scales: number[]; // from a field's steps to the interface's units
  private readonly changed: Uint8Array; // lives whose pieces changed in the frame
  private readonly pose = new Float64Array(FIELDS);

  constructor(c: ColumnReader, units: UnitsReader) {
    this.units = units;
    this.counts = c.filled("unit.pieces", units.count);
    const rows = pieceRowsOf(units.types, this.counts);
    atMost(MAX_ROWS, rows.count, "pieces in a chunk");
    this.starts = new Uint32Array(units.count + 1);
    this.lifeOf = new Uint32Array(rows.count);
    this.wordOf = new Uint32Array(rows.count);
    this.layOut(rows);
    this.records = new Uint32Array(rows.count * WORDS);
    this.changed = new Uint8Array(units.count);
    this.scales = POSE.map(
      (f, k) => c.stepOf(`piece.${f}`) * (k < OFFSETS ? 1 / PIECE_TRANSLATION_STEP : TURN_UNITS),
    );
    const first = POSE.map((f) => c.filled(`piece.${f}`, rows.count));
    this.start(first, c.filled("piece.flags", rows.count));
    const born = Int16Array.from(this.lifeOf, (life) => units.from[life] as number);
    this.lines = new Lines(c, (row, k) => (first[k]?.[row] as number) | 0, born);
    this.hidden = new LogReader(c, "piece.flags");
  }

  private layOut(rows: PieceRows): void {
    for (let life = 0; life < this.counts.length; life++) {
      const count = this.counts[life] as number;
      const start = this.starts[life] as number;
      this.starts[life + 1] = start + count * WORDS;
      for (let p = 0; p < count; p++) {
        const row = (rows.first[life] as number) + p * (rows.stride[life] as number);
        this.lifeOf[row] = life;
        this.wordOf[row] = start + p * WORDS;
      }
    }
  }

  private start(first: Uint32Array[], flags: Uint32Array): void {
    for (let row = 0; row < flags.length; row++) {
      for (let k = 0; k < FIELDS; k++) this.pose[k] = (first[k]?.[row] as number) | 0;
      this.setPose(row, this.pose);
      this.records[(this.wordOf[row] as number) + FLAGS] = flags[row] as number;
    }
  }

  /** Goes on to frame `t`, the one after the last (0 at first). */
  next(t: number): void {
    this.changed.fill(0);
    for (let i = 0; i < this.lines.rows.length; i++) {
      if (!this.lines.moves(i, t)) continue;
      this.lines.at(i, t, this.pose);
      const row = this.lines.rows[i] as number;
      if (this.setPose(row, this.pose)) this.changed[this.lifeOf[row] as number] = 1;
    }
    this.hidden.upTo(t, (row, flags) => {
      this.records[(this.wordOf[row] as number) + FLAGS] = flags;
      this.changed[this.lifeOf[row] as number] = 1;
    });
  }

  /** Whether the row's record is another one now. */
  private setPose(row: number, pose: Float64Array): boolean {
    const at = this.wordOf[row] as number;
    let changed = false;
    for (let k = 0; k < FIELDS; k += 2) {
      const word = (this.part(pose, k) | (this.part(pose, k + 1) << 16)) >>> 0;
      if (this.records[at + k / 2] === word) continue;
      this.records[at + k / 2] = word;
      changed = true;
    }
    return changed;
  }

  private part(pose: Float64Array, k: number): number {
    return Math.round((pose[k] as number) * (this.scales[k] as number)) & 0xffff;
  }

  /** The units whose pieces are new or changed in frame `t`, the frame read last. */
  updates(t: number, frame: number): PieceUpdate[] {
    const { from } = this.units;
    return this.list(
      t,
      frame,
      (life) => this.changed[life] === 1 || from[life] === t || this.units.diesIn(life, t),
    );
  }

  /** Every living unit's pieces in frame `t`. */
  held(t: number, frame: number): PieceUpdate[] {
    return this.list(t, frame, () => true);
  }

  private list(t: number, frame: number, wanted: (life: number) => boolean): PieceUpdate[] {
    const out: PieceUpdate[] = [];
    for (let life = 0; life < this.units.count; life++)
      if (wanted(life) && this.units.isAlive(life, t)) out.push(this.update(life, t, frame));
    return out;
  }

  /** A unit's pieces; it leaves none in the frame it dies in. */
  private update(life: number, t: number, frame: number): PieceUpdate {
    const start = this.starts[life] as number;
    const end = this.units.diesIn(life, t) ? start : (this.starts[life + 1] as number);
    return {
      id: this.units.ids[life] as number,
      countDef: (((end - start) / WORDS) | ((this.units.types[life] as number) << 16)) >>> 0,
      entryFrame: frame,
      records: this.records.subarray(start, end),
    };
  }
}
