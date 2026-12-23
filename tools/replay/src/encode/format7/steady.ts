// Values that change by nearly the same amount each frame while they change (places, headings,
// health): the first one in a column, then of each change how it differs from the one in the frame
// before (0 when there was none).
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { SeriesWriter } from "../../../../../renderer/ts/stream/src/format7/series.ts";

export interface SteadyRow {
  from: number; // the frame of the chunk the courses start in
  courses: Float64Array[]; // by field, a whole number of steps a frame
}

export function putSteady(
  c: ColumnWriter,
  table: string,
  group: string,
  fields: string[],
  rows: SteadyRow[],
): void {
  fields.forEach((name, k) => {
    c.put(
      `${table}.${name}`,
      rows.map((r) => r.courses[k]?.[0] as number),
    );
  });
  const series = new SeriesWriter(fields);
  for (const r of rows) {
    series.row();
    putChanges(series, r);
  }
  series.finish(c, `${table}.${group}`);
}

function putChanges(series: SeriesWriter, r: SteadyRow): void {
  const last = r.courses.map(() => 0); // each field's change in the frame before
  const values = r.courses.map(() => 0);
  const length = r.courses[0]?.length ?? 0;
  for (let t = 1; t < length; t++) {
    let changed = 0;
    r.courses.forEach((course, k) => {
      const change = (course[t] as number) - (course[t - 1] as number);
      if (change !== 0) changed |= 1 << k;
      values[k] = change - (last[k] as number);
      last[k] = change;
    });
    if (changed !== 0) series.change(r.from + t, changed, values);
  }
}
