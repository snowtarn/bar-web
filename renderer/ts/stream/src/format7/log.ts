// What changes seldom, as columns: a row a change, in the order of the frames. Named under a prefix:
//   <prefix>.frame  of the chunk
//   <prefix>.row    what changes: a row of the table the prefix belongs to
//   <prefix>.value  what it is from then on
import type { ColumnReader, ColumnWriter } from "./columns.ts";

export interface LogEntry {
  frame: number;
  row: number;
  value: number;
}

export function writeLog(c: ColumnWriter, prefix: string, entries: LogEntry[]): void {
  const sorted = [...entries].sort((a, b) => a.frame - b.frame || a.row - b.row);
  for (const key of ["frame", "row", "value"] as const)
    c.put(
      `${prefix}.${key}`,
      sorted.map((e) => e[key]),
    );
}

export class LogReader {
  private readonly frames: Uint32Array;
  private readonly rows: Uint32Array;
  private readonly values: Uint32Array;
  private at = 0;

  constructor(c: ColumnReader, prefix: string) {
    this.frames = c.values(`${prefix}.frame`);
    this.rows = c.values(`${prefix}.row`);
    this.values = c.values(`${prefix}.value`);
  }

  /** Gives `set` the changes up to frame `t` that were not given yet. */
  upTo(t: number, set: (row: number, value: number) => void): void {
    for (; this.at < this.frames.length && (this.frames[this.at] as number) <= t; this.at++)
      set(this.rows[this.at] as number, this.values[this.at] as number);
  }
}
