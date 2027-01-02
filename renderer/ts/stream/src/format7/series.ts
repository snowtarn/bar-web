// What changes often, as columns: for each row (a unit, a piece, a team) the frames it changes in,
// for each such frame which of its fields change, and each field's values in a column of its own, all
// in the order of the rows and then of the frames. Named under a prefix:
//   <prefix>.seconds  per row: the seconds of the chunk with a change, a bit each
//   <prefix>.frames   per such second: its frames with a change, a bit each
//   <prefix>.fields   per such frame: the fields that change, a bit each (not there with one field)
//   <prefix>.<field>  per change of the field: its value, whose meaning is the table's
import type { ColumnReader, ColumnWriter } from "./columns.ts";
import { atMost, MAX_VALUES } from "./limits.ts";

export const SECOND = 30; // frames
/** Of a chunk at most: each is a bit of a row's `seconds`. */
export const SECONDS = 32;

export class SeriesWriter {
  private readonly names: string[];
  private readonly seconds: number[] = [];
  private readonly frames: number[] = [];
  private readonly fields: number[] = [];
  private readonly values: number[][];
  private second = -1; // the open one of the open row

  /** @param names the fields, by their bit */
  constructor(names: string[]) {
    this.names = names;
    this.values = names.map(() => []);
  }

  /** The next row: its changes follow, in the order of the frames. */
  row(): void {
    this.seconds.push(0);
    this.second = -1;
  }

  /** The open row changes at frame `t` of the chunk: `values[k]` for each bit k of `fields`. */
  change(t: number, fields: number, values: ArrayLike<number>): void {
    this.open(Math.floor(t / SECOND));
    const last = this.frames.length - 1;
    this.frames[last] = (this.frames[last] as number) | (1 << (t % SECOND));
    this.fields.push(fields);
    for (let k = 0; k < this.names.length; k++)
      if ((fields >>> k) & 1) this.values[k]?.push(values[k] as number);
  }

  private open(second: number): void {
    if (second === this.second) return;
    if (second >= SECONDS) throw new Error(`a chunk is longer than ${SECONDS} seconds`);
    const row = this.seconds.length - 1;
    this.seconds[row] = (this.seconds[row] as number) | (1 << second);
    this.frames.push(0);
    this.second = second;
  }

  /** @param put stores a field's values: as whole numbers unless the table says otherwise */
  finish(
    c: ColumnWriter,
    prefix: string,
    put = (name: string, values: number[]) => c.put(name, values),
  ): void {
    if (this.fields.length === 0) return;
    c.put(`${prefix}.seconds`, this.seconds);
    c.put(`${prefix}.frames`, this.frames);
    if (this.names.length > 1) c.put(`${prefix}.fields`, this.fields);
    this.names.forEach((name, k) => {
      put(`${prefix}.${name}`, this.values[k] as number[]);
    });
  }
}

/** The changes of the rows that have any, each row's read in the order of the frames. */
export class SeriesReader {
  readonly rows: Uint32Array; // those with a change; what follows is by the place in this list
  private readonly times: Uint16Array; // every change's frame
  private readonly fields: Uint32Array | null;
  private readonly at: Uint32Array; // each row's next change
  private readonly end: Uint32Array; // and where its changes end
  private readonly columns: Uint32Array[] | Float32Array[];
  private readonly valueAt: Uint32Array[]; // each row's next value, by field

  constructor(
    c: ColumnReader,
    prefix: string,
    names: string[],
    read: (name: string) => Uint32Array | Float32Array = (name) => c.values(name),
  ) {
    const seconds = c.values(`${prefix}.seconds`);
    const frames = c.values(`${prefix}.frames`);
    this.rows = Uint32Array.from(seconds.keys()).filter((row) => seconds[row] !== 0);
    this.times = new Uint16Array(atMost(MAX_VALUES, sumOf(frames, bitsIn), `changes of ${prefix}`));
    this.at = new Uint32Array(this.rows.length);
    this.end = new Uint32Array(this.rows.length);
    this.listTimes(seconds, frames);
    this.fields = names.length > 1 ? c.values(`${prefix}.fields`) : null;
    this.columns = names.map((name) => read(`${prefix}.${name}`)) as Uint32Array[];
    this.valueAt = names.map(() => new Uint32Array(this.rows.length));
    this.findValues();
  }

  private listTimes(seconds: Uint32Array, frames: Uint32Array): void {
    let [n, f] = [0, 0];
    this.rows.forEach((row, i) => {
      this.at[i] = n;
      for (let left = seconds[row] as number; left !== 0; left &= left - 1) {
        const from = lowestBit(left) * SECOND;
        for (let mask = frames[f++] as number; mask !== 0; mask &= mask - 1)
          this.times[n++] = from + lowestBit(mask);
      }
      this.end[i] = n;
    });
  }

  private findValues(): void {
    const next = new Uint32Array(this.columns.length);
    for (let i = 0; i < this.rows.length; i++) {
      this.valueAt.forEach((starts, k) => {
        starts[i] = next[k] as number;
      });
      for (let at = this.at[i] as number; at < (this.end[i] as number); at++)
        for (let left = this.fieldsAt(at); left !== 0; left &= left - 1) {
          const k = lowestBit(left);
          if (k < next.length) next[k] = (next[k] as number) + 1;
        }
    }
  }

  private fieldsAt(change: number): number {
    return this.fields ? (this.fields[change] as number) : 1;
  }

  /** The frame of the next change of the i-th row, -1 after its last. */
  nextTime(i: number): number {
    const at = this.at[i] as number;
    return at < (this.end[i] as number) ? (this.times[at] as number) : -1;
  }

  /** Takes the i-th row's next change: `set` gets each field it changes with its value. */
  take(i: number, set: (field: number, value: number) => void): void {
    const at = this.at[i] as number;
    this.at[i] = at + 1;
    for (let left = this.fieldsAt(at); left !== 0; left &= left - 1) {
      const k = lowestBit(left);
      const column = this.columns[k];
      if (!column) continue; // a field this player does not know
      const starts = this.valueAt[k] as Uint32Array;
      const value = starts[i] as number;
      starts[i] = value + 1;
      set(k, column[value] as number);
    }
  }
}

const lowestBit = (v: number): number => 31 - Math.clz32(v & -v);

export function bitsIn(v: number): number {
  let n = v - ((v >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function sumOf(values: Uint32Array, of: (v: number) => number): number {
  let n = 0;
  for (let i = 0; i < values.length; i++) n += of(values[i] as number);
  return n;
}
