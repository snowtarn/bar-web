// Tables of records as columns: a row a record, a column a field, named `<table>.<field>`. The
// format has its own names (tables.ts); where a field lies in the render interface's record is this
// player's business. Rows are in the order they are read in (by frame), and so are the columns that
// say what a row is; the others can be sorted by one of those (`by`), so that alike things lie together.
import type { ColumnReader, ColumnWriter } from "./columns.ts";
import { atMost, MAX_ROWS } from "./limits.ts";
import { putTexts, textIn, textsOf } from "./texts.ts";

export type FieldType = "u8" | "u16" | "i16" | "u32" | "f32";

export interface Field {
  name: string;
  at: number; // bytes from the record's start
  type: FieldType;
  missing?: number; // what a recording without the column means (default 0; bits of a float)
  bit?: number; // yes or no: this bit of the 32 at `at`
  textBytes?: number; // a text (texts.ts) in a field of this many bytes
}

export interface Table {
  name: string;
  words: number; // a record's
  fields: Field[];
  by?: string; // rows alike in this field lie together in the columns after it
}

const MASK: Record<FieldType, number> = {
  u8: 0xff,
  u16: 0xffff,
  i16: 0xffff,
  u32: 0xffffffff,
  f32: 0xffffffff,
};

const columnOf = (t: Table, f: Field) => `${t.name}.${f.name}`;

/** A field of every record, as whole numbers or bits. */
function valuesOf(f: Field, records: Uint32Array, words: number): Uint32Array {
  const out = new Uint32Array(records.length / words);
  const shift = (f.at % 4) * 8;
  for (let i = 0, at = f.at >> 2; i < out.length; i++, at += words)
    out[i] = ((records[at] as number) >>> shift) & MASK[f.type];
  if (f.bit) return out.map((v) => (v & (f.bit as number) ? 1 : 0));
  return f.type === "i16" ? out.map((v) => (v << 16) >> 16) : out;
}

/** The rows sorted by a key, alike ones in their order: order[k] is the k-th one's row. */
export function sortedBy(keys: Uint32Array): Uint32Array {
  return Uint32Array.from(keys.keys()).sort(
    (a, b) => (keys[a] as number) - (keys[b] as number) || a - b,
  );
}

const inOrder = (values: Uint32Array, order: Uint32Array | null) =>
  order ? order.map((row) => values[row] as number) : values;

/** Where a text field is in each record. (Texts keep the order of the rows.) */
function textFields(t: Table, f: Field, records: Uint32Array): Uint8Array[] {
  const bytes = new Uint8Array(records.buffer, records.byteOffset, records.byteLength);
  return Array.from({ length: records.length / t.words }, (_, row) => {
    const at = row * t.words * 4 + f.at;
    return textIn(bytes.subarray(at, at + (f.textBytes as number)));
  });
}

/** A text ends with a zero, so one too long for the field is cut. */
function placeTexts(texts: Uint8Array[], t: Table, f: Field, records: Uint32Array): void {
  const bytes = new Uint8Array(records.buffer);
  texts.forEach((text, row) => {
    bytes.set(text.subarray(0, (f.textBytes as number) - 1), row * t.words * 4 + f.at);
  });
}

/** Fields up to the one the rows are sorted by stay in the order of the rows. */
function sortedFrom(t: Table): number {
  return t.by === undefined ? t.fields.length : t.fields.findIndex((f) => f.name === t.by) + 1;
}

/** A column that would say its default of every row; the first one stays, it can tell how many. */
const saysNothing = (f: Field, place: number, values: Uint32Array) =>
  place > 0 && values.every((v) => v === (f.missing ?? 0));

export function writeRecords(c: ColumnWriter, t: Table, records: Uint32Array): void {
  let order: Uint32Array | null = null;
  for (const [i, f] of t.fields.entries()) {
    if (f.textBytes) {
      putTexts(c, columnOf(t, f), textFields(t, f, records));
      continue;
    }
    const values = valuesOf(f, records, t.words);
    if (saysNothing(f, i, values)) continue;
    const stored = inOrder(values, i >= sortedFrom(t) ? order : null);
    if (f.name === t.by) order = sortedBy(values);
    if (f.type === "f32") c.putFloats(columnOf(t, f), new Float32Array(stored.buffer));
    else c.put(columnOf(t, f), stored);
  }
}

/** The records with every field this player knows; the rest of a record is 0. */
export function readRecords(c: ColumnReader, t: Table, count: number): Uint32Array {
  const records = new Uint32Array(atMost(MAX_ROWS, count, `rows of ${t.name}`) * t.words);
  let order: Uint32Array | null = null;
  for (const [i, f] of t.fields.entries()) {
    if (f.textBytes) {
      placeTexts(textsOf(c, columnOf(t, f), count), t, f, records);
      continue;
    }
    const values = storedOf(c, t, f, count);
    place(records, t.words, f, values, i >= sortedFrom(t) ? order : null);
    if (f.name === t.by) order = sortedBy(values);
  }
  return records;
}

function storedOf(c: ColumnReader, t: Table, f: Field, count: number): Uint32Array {
  const name = columnOf(t, f);
  if (f.type !== "f32" || !c.has(name)) return c.filled(name, count, f.missing);
  const values = c.floats(name);
  if (values.length !== count)
    throw new Error(`${values.length} values of ${name} for ${count} rows`);
  return new Uint32Array(values.buffer);
}

function place(
  records: Uint32Array,
  words: number,
  f: Field,
  values: Uint32Array,
  order: Uint32Array | null,
): void {
  const [at, shift, mask] = [f.at >> 2, (f.at % 4) * 8, MASK[f.type]];
  for (let k = 0; k < values.length; k++) {
    const to = (order ? (order[k] as number) : k) * words + at;
    const value = f.bit ? (values[k] ? f.bit : 0) : (values[k] as number) & mask;
    records[to] = (records[to] as number) | (value << shift);
  }
}

/** Where each frame's rows start: starts[t] to starts[t + 1] are frame t's (`frames` ascending). */
export function startsOf(frames: Uint32Array, count: number): Uint32Array {
  const starts = new Uint32Array(count + 1);
  for (const t of frames) if (t < count) starts[t + 1] = (starts[t + 1] as number) + 1;
  for (let t = 0; t < count; t++) starts[t + 1] = (starts[t + 1] as number) + (starts[t] as number);
  return starts;
}

/** The records of a table without frames: as many as its first field has values. */
export function readAll(c: ColumnReader, t: Table): Uint32Array {
  return readRecords(c, t, c.values(columnOf(t, t.fields[0] as Field)).length);
}

/** A table whose rows are written in a frame each (`<table>.frame`, of the chunk). */
export class FramedRecords {
  readonly frames: Uint32Array;
  readonly records: Uint32Array;
  private readonly starts: Uint32Array;
  private readonly words: number;

  constructor(c: ColumnReader, t: Table, frames: number) {
    this.frames = c.values(`${t.name}.frame`);
    this.records = readRecords(c, t, this.frames.length);
    this.starts = startsOf(this.frames, frames);
    this.words = t.words;
  }

  /** The records of frames `from` to `to`, both included. */
  between(from: number, to: number): Uint32Array {
    const start = (t: number) => (this.starts[t] as number) * this.words;
    return this.records.subarray(start(Math.max(0, from)), start(to + 1));
  }
}

/**
 * Turns a field that says how many frames before `frameOf` its row something was into that frame,
 * and back: the difference the other way round is the same.
 */
export function agesAndFrames(
  records: Uint32Array,
  words: number,
  at: number,
  frameOf: (row: number) => number,
): void {
  for (let row = 0; row * words < records.length; row++) {
    const to = row * words + at / 4;
    records[to] = (frameOf(row) - (records[to] as number)) >>> 0;
  }
}
