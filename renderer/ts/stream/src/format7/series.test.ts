import assert from "node:assert/strict";
import { test } from "node:test";
import { ColumnReader, ColumnWriter, SchemaWriter } from "./columns.ts";
import { SECOND, SECONDS, SeriesReader, SeriesWriter } from "./series.ts";

type Changes = [t: number, field: number, value: number][];

/** What a reader that knows `known` gets of rows written with fields x, y and z. */
function readBack(rows: [t: number, fields: number, values: number[]][][], known: string[]) {
  const schema = new SchemaWriter();
  const c = new ColumnWriter(schema, () => ({ encoding: "varint", group: 0 }));
  const w = new SeriesWriter(["x", "y", "z"]);
  for (const row of rows) {
    w.row();
    for (const [t, fields, values] of row) w.change(t, fields, values);
  }
  w.finish(c, "ship");
  const s = new SeriesReader(new ColumnReader(schema.columns, c.finish()), "ship", known);
  return new Map(
    [...s.rows].map((row, i) => {
      const changes: Changes = [];
      for (let t = s.nextTime(i); t >= 0; t = s.nextTime(i))
        s.take(i, (field, value) => changes.push([t, field, value]));
      return [row, changes];
    }),
  );
}

const SHIPS: [number, number, number[]][][] = [
  [],
  [
    [0, 0b1, [5]],
    [29, 0b110, [0, 6, 7]],
    [239, 0b11, [8, 9]],
  ],
  [[60, 0b100, [0, 0, 4]]],
];

test("each row gives its changes in the order of the frames", () => {
  const read = readBack(SHIPS, ["x", "y", "z"]);
  assert.deepEqual([...read.keys()], [1, 2]);
  assert.deepEqual(read.get(1), [
    [0, 0, 5],
    [29, 1, 6],
    [29, 2, 7],
    [239, 0, 8],
    [239, 1, 9],
  ]);
  assert.deepEqual(read.get(2), [[60, 2, 4]]);
});

test("a field added later is passed over", () => {
  const read = readBack(SHIPS, ["x", "y"]);
  assert.deepEqual(read.get(1), [
    [0, 0, 5],
    [29, 1, 6],
    [239, 0, 8],
    [239, 1, 9],
  ]);
  assert.deepEqual(read.get(2), []);
});

test("a change is written up to the last second a chunk can have, and none after it", () => {
  const last = SECONDS * SECOND - 1;
  const ship = (t: number): [number, number, number[]][][] => [[[t, 0b1, [5]]]];
  assert.deepEqual(readBack(ship(last), ["x", "y", "z"]).get(0), [[last, 0, 5]]);
  assert.throws(() => readBack(ship(last + 1), ["x", "y", "z"]), /longer than 32 seconds/);
});
