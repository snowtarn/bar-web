// Entries that come and go and change now and then, collected over a chunk, as columns: what they
// mean to a reader is in entries.ts of the stream package.
import type {
  ColumnWriter,
  PlanOf,
} from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import type { Field } from "../../../../../renderer/ts/stream/src/format7/records.ts";
import { SeriesWriter } from "../../../../../renderer/ts/stream/src/format7/series.ts";

const BEFORE = -1; // there before the chunk
const STAYS = -1;
const MASK: Partial<Record<Field["type"], number>> = { u8: 0xff, u16: 0xffff };

export interface Entry {
  key: number;
  from: number;
  to: number;
  first: number[]; // its fields' values
  changes: { t: number; fields: number; values: number[] }[];
  now: number[];
}

export class EntriesCollector {
  private readonly table: string;
  private readonly fields: Field[];
  private readonly steps: (number | undefined)[]; // by field
  private readonly sortField: number; // -1: none
  private entries: Entry[] = [];
  private there = new Map<number, Entry>();

  /** @param sortedBy a field: the rows alike in it lie together (none: the rows by key) */
  constructor(table: string, fields: Field[], planOf: PlanOf, sortedBy?: string) {
    this.table = table;
    this.sortField = fields.findIndex((f) => f.name === sortedBy);
    this.fields = fields;
    this.steps = fields.map((f) =>
      f.type === "f32" ? planOf(`${table}.${f.name}`).step : undefined,
    );
  }

  /** Starts a chunk; what is there before it is set at BEFORE. */
  start(): void {
    this.entries = [];
    this.there = new Map();
  }

  /**
   * The entry has this record from frame `t` on (none: before the chunk).
   * @param from the same frame of the chunk, where the changes' frames count from 1
   */
  set(key: number, record: Uint32Array, t = BEFORE, from = t): void {
    const values = this.valuesOf(record);
    const known = this.there.get(key);
    if (known) change(known, values, t);
    else {
      const entry = { key, from, to: STAYS, first: values, changes: [], now: values };
      this.entries.push(entry);
      this.there.set(key, entry);
    }
  }

  /** The entry is gone from frame `t` on. */
  remove(key: number, t: number): void {
    const entry = this.there.get(key);
    if (entry) entry.to = t;
    this.there.delete(key);
  }

  get keys(): number[] {
    return [...this.there.keys()];
  }

  private valuesOf(record: Uint32Array): number[] {
    const floats = new Float32Array(record.buffer, record.byteOffset, record.length);
    return this.fields.map((f, k) => {
      if (f.type === "f32") return rounded(floats[f.at / 4] as number, this.steps[k]);
      const word = (record[f.at >> 2] as number) >>> ((f.at % 4) * 8);
      return (word & (MASK[f.type] ?? 0xffffffff)) >>> 0;
    });
  }

  /** The entries' keys in the order of their rows. */
  finish(c: ColumnWriter): { key: number; from: number }[] {
    const kind = (e: Entry) => e.first[this.sortField] ?? 0;
    const rows = this.entries
      .filter((e) => e.to !== 0) // there before the chunk only
      .sort((a, b) => kind(a) - kind(b) || a.key - b.key || a.from - b.from);
    c.put(
      `${this.table}.made`,
      rows.map((e) => e.from + 1),
    );
    c.put(
      `${this.table}.gone`,
      rows.map((e) => Math.max(0, e.to)),
    );
    this.fields.forEach((f, k) => {
      const first = rows.map((e) => e.first[k] as number);
      put(c, `${this.table}.${f.name}`, f, first);
    });
    this.putChanges(c, rows);
    return rows;
  }

  private putChanges(c: ColumnWriter, rows: Entry[]): void {
    const series = new SeriesWriter(this.fields.map((f) => f.name));
    for (const e of rows) {
      series.row();
      for (const x of e.changes) series.change(x.t, x.fields, x.values);
    }
    const byName = new Map(this.fields.map((f) => [`${this.table}.now.${f.name}`, f]));
    series.finish(c, `${this.table}.now`, (name, values) =>
      put(c, name, byName.get(name) as Field, values),
    );
  }
}

function put(c: ColumnWriter, name: string, f: Field, values: number[]): void {
  if (f.type === "f32") c.putFloats(name, Float32Array.from(values));
  else c.put(name, values);
}

const rounded = (v: number, step: number | undefined) =>
  step ? Math.fround(Math.round(v / step) * step) : v;

/** Notes the fields that are others now; in a chunk's first frame the first values are. */
function change(e: Entry, values: number[], t: number): void {
  if (t === 0 && e.from === BEFORE) e.first = values;
  const fields = values.reduce((bits, v, k) => (v === e.now[k] ? bits : bits | (1 << k)), 0);
  if (fields !== 0 && t > 0) e.changes.push({ t, fields, values });
  e.now = values;
}
