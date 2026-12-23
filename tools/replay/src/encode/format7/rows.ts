// Records collected over a chunk, each with the frame it is written in, as a table's columns.
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { type Table, writeRecords } from "../../../../../renderer/ts/stream/src/format7/records.ts";

export class Rows {
  private readonly table: Table;
  private readonly frames: number[] = [];
  private words: Uint32Array;
  count = 0;

  constructor(table: Table) {
    this.table = table;
    this.words = new Uint32Array(64 * table.words);
  }

  /** Adds a copy of a record; `change` may alter it. */
  add(t: number, record: Uint32Array, change?: (own: Uint32Array) => void): void {
    const at = this.count * this.table.words;
    if (at === this.words.length) this.grow();
    this.words.set(record, at);
    change?.(this.words.subarray(at, at + this.table.words));
    this.frames.push(t);
    this.count++;
  }

  private grow(): void {
    const grown = new Uint32Array(this.words.length * 2);
    grown.set(this.words);
    this.words = grown;
  }

  private get records(): Uint32Array {
    return this.words.subarray(0, this.count * this.table.words);
  }

  /** The records alone. */
  put(c: ColumnWriter): void {
    if (this.count > 0) writeRecords(c, this.table, this.records);
  }

  /** With each one's frame. */
  putFramed(c: ColumnWriter): void {
    c.put(`${this.table.name}.frame`, this.frames);
    this.put(c);
  }
}

/** Turns a record's field from a frame into how long before `frame` it was. */
export function toAge(record: Uint32Array, at: number, frame: number): void {
  record[at / 4] = (frame - (record[at / 4] as number)) >>> 0;
}
