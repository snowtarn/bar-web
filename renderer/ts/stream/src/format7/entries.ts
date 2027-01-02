// Entries that come and go and change now and then (builders at work, teams, units' details). A row
// is an entry from the frame it comes in to the one it is gone in: `<table>.made` and `.gone`, its
// first values `<table>.<field>`, and its changes `<table>.now.*`, here the new values as they are.
import type { ColumnReader } from "./columns.ts";
import { atMost, MAX_ENTRIES } from "./limits.ts";
import type { Field } from "./records.ts";
import { SeriesReader } from "./series.ts";

const isFloat = (f: Field) => f.type === "f32";
const MASK: Partial<Record<Field["type"], number>> = { u8: 0xff, u16: 0xffff };

export class EntriesReader {
  readonly count: number; // rows
  private readonly fields: Field[];
  private readonly words: number;
  private readonly made: Uint32Array;
  private readonly gone: Uint32Array;
  private readonly values: Uint32Array; // each row's record
  private readonly series: SeriesReader;

  /** @param fields by their bit in `<table>.now.fields`; @param words of a record */
  constructor(c: ColumnReader, table: string, fields: Field[], words: number) {
    this.fields = fields;
    this.words = words;
    this.made = c.values(`${table}.made`);
    this.count = atMost(MAX_ENTRIES, this.made.length, `entries of ${table}`);
    this.gone = c.filled(`${table}.gone`, this.count);
    this.values = new Uint32Array(this.count * words);
    const read = (name: string, f: Field) =>
      isFloat(f) ? new Uint32Array(c.floats(name).buffer) : c.values(name);
    for (const f of fields)
      read(`${table}.${f.name}`, f).forEach((value, row) => {
        this.set(row, f, value);
      });
    const byName = new Map(fields.map((f) => [`${table}.now.${f.name}`, f]));
    const names = fields.map((f) => f.name);
    this.series = new SeriesReader(c, `${table}.now`, names, (name) =>
      read(name, byName.get(name) as Field),
    );
  }

  private set(row: number, f: Field, value: number): void {
    const at = row * this.words + (f.at >> 2);
    const shift = (f.at % 4) * 8;
    const mask = (MASK[f.type] ?? 0xffffffff) << shift;
    this.values[at] = (((this.values[at] as number) & ~mask) | (value << shift)) >>> 0;
  }

  /** Goes on to frame `t`, the one after the last; the rows that change in it. */
  next(t: number): number[] {
    const changed: number[] = [];
    for (let i = 0; i < this.series.rows.length; i++) {
      if (this.series.nextTime(i) !== t) continue;
      const row = this.series.rows[i] as number;
      this.series.take(i, (k, value) => this.set(row, this.fields[k] as Field, value));
      changed.push(row);
    }
    return changed;
  }

  /** The rows of the entries that come in frame `t`, and of those that are gone in it. */
  coming(t: number): number[] {
    return rowsWith(this.made, t + 1);
  }

  going(t: number): number[] {
    return rowsWith(this.gone, t);
  }

  comesOrGoes(t: number): boolean {
    return this.made.includes(t + 1) || this.gone.includes(t);
  }

  record(row: number): Uint32Array {
    return this.values.subarray(row * this.words, (row + 1) * this.words);
  }

  /** The records of the entries there are in frame `t`, the frame read last. */
  records(t: number): Uint32Array {
    const rows = this.there(t);
    const out = new Uint32Array(rows.length * this.words);
    rows.forEach((row, i) => {
      out.set(this.record(row), i * this.words);
    });
    return out;
  }

  there(t: number): number[] {
    const isThere = (gone: number, row: number) =>
      (this.made[row] as number) <= t + 1 && (gone === 0 || t < gone);
    return [...this.gone.keys()].filter((row) => isThere(this.gone[row] as number, row));
  }
}

function rowsWith(values: Uint32Array, wanted: number): number[] {
  const out: number[] = [];
  for (let row = 0; row < values.length; row++) if (values[row] === wanted) out.push(row);
  return out;
}
