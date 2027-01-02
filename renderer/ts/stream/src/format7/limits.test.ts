// What a damaged file, or one made to do harm, asks for is refused before memory is taken.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ByteSink } from "../format/bytes.ts";
import { ColumnReader } from "./columns.ts";
import { decodeValues } from "./encodings.ts";
import { MAX_VALUES } from "./limits.ts";

const HUGE = 2 ** 32 - 1;

/** A file of one column that says it has `count` values in these bytes. */
function fileOf(count: number, bytes: number[]): Uint8Array {
  const sink = new ByteSink();
  sink.varint(0);
  sink.varint(count);
  sink.raw(Uint8Array.from(bytes));
  return sink.bytes();
}

test("a file with more values than any recording's is refused when it is opened", () => {
  const schema = [{ name: "a", encoding: "runs" }];
  assert.throws(() => new ColumnReader(schema, fileOf(HUGE, [])), /values in a file/);
  const twice = [...fileOf(MAX_VALUES, []), ...fileOf(1, [1])];
  assert.throws(() => new ColumnReader(schema, Uint8Array.from(twice)), /values in a file/);
});

test("numbers that are not there, runs of nothing and planes of another length are refused", () => {
  const decode = (encoding: string, bytes: number[], count: number) =>
    decodeValues(encoding, Uint8Array.from(bytes), count);
  assert.throws(() => decode("varint", [1, 2], 3), /3 numbers in 2 bytes/);
  assert.throws(() => decode("runs", [7, 0, 7, 3], 3), /a run/);
  assert.throws(() => decode("runs", [7, 4], 3), /a run/);
  assert.throws(() => decode("planes", [1, 2, 0, 0], 3), /a plane/);
});

test("a column with another number of values than its table has rows is refused", () => {
  const c = new ColumnReader([{ name: "a", encoding: "varint" }], fileOf(2, [5, 6]));
  assert.deepEqual([...c.filled("a", 2)], [5, 6]);
  assert.throws(() => c.filled("a", 3), /2 values of a for 3 rows/);
});
