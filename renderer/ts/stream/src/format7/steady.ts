// Values that change by nearly the same amount each frame while they change (places, headings,
// health): a column of first values, and a series of how each change differs from the one in the
// frame before (0 when there was none).
import type { ColumnReader } from "./columns.ts";
import { SeriesReader } from "./series.ts";

/** A few fields of a table, frame by frame. */
export class SteadyReader {
  readonly values: Float64Array[]; // by field, by row, in the field's steps
  readonly scales: number[];
  private readonly series: SeriesReader;
  private readonly rates: Float64Array[];
  private readonly movedAt: Int16Array[];

  constructor(c: ColumnReader, table: string, group: string, fields: string[], rows: number) {
    this.series = new SeriesReader(c, `${table}.${group}`, fields, (name) => {
      const v = c.whole(name);
      return new Uint32Array(v.buffer); // signed again in `change`
    });
    this.values = fields.map((f) =>
      Float64Array.from(c.filled(`${table}.${f}`, rows), (v) => v | 0),
    );
    this.scales = fields.map((f) => c.stepOf(`${table}.${f}`));
    this.rates = fields.map(() => new Float64Array(rows));
    this.movedAt = fields.map(() => new Int16Array(rows).fill(-2));
  }

  /** Goes on to frame `t`, the one after the last; `changed` gets each row that changes. */
  next(t: number, changed: (row: number) => void): void {
    const { rows } = this.series;
    let row = 0;
    const set = (field: number, value: number) => this.change(field, row, t, value | 0);
    for (let i = 0; i < rows.length; i++) {
      if (this.series.nextTime(i) !== t) continue;
      row = rows[i] as number;
      this.series.take(i, set);
      changed(row);
    }
  }

  private change(field: number, row: number, t: number, value: number): void {
    const [values, rates] = [this.values[field], this.rates[field]] as [Float64Array, Float64Array];
    const moved = this.movedAt[field] as Int16Array;
    const rate = (moved[row] === t - 1 ? (rates[row] as number) : 0) + value;
    rates[row] = rate;
    moved[row] = t;
    values[row] = (values[row] as number) + rate;
  }

  of(field: number, row: number): number {
    return (this.values[field]?.[row] as number) * (this.scales[field] as number);
  }
}
