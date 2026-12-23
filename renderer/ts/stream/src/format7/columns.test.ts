import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ColumnPlan,
  ColumnReader,
  ColumnWriter,
  SchemaWriter,
  strangeColumn,
} from "./columns.ts";
import { decodeValues, type Encoding, encodeValues, isKnownEncoding } from "./encodings.ts";

const plan =
  (encoding: Encoding, more: Partial<ColumnPlan> = {}) =>
  (): ColumnPlan => ({
    encoding,
    group: 0,
    ...more,
  });

const ENCODINGS: Encoding[] = [
  "varint",
  "runs",
  "planes",
  "signed varint",
  "signed planes",
  "signed runs",
  "delta varint",
  "delta planes",
  "delta runs",
];
const SAMPLES = {
  nothing: [],
  "one value": [7, 7, 7, 7],
  "small numbers": [3, 0, -2, 5, 5, 5, -128, 300],
  "all of 32 bits": [0, 0xffffffff, 0x80000000, 0x7fffffff, 1],
};

for (const encoding of ENCODINGS)
  for (const [what, sample] of Object.entries(SAMPLES))
    test(`${encoding} gives ${what} back`, () => {
      const values = Uint32Array.from(sample);
      const bytes = encodeValues(encoding, values);
      assert.deepEqual(decodeValues(encoding, bytes, values.length), values);
    });

test("a file holds a name once", () => {
  const w = new ColumnWriter(new SchemaWriter(), plan("varint"));
  w.put("a", [1]);
  assert.throws(() => w.put("a", [2]), /two columns a/);
});

test("columns come back by name, the lowest group first in the file", () => {
  const schema = new SchemaWriter();
  const w = new ColumnWriter(schema, (name) => ({
    encoding: "varint",
    group: name === "a" ? 1 : 0,
  }));
  w.put("a", [1, 2]);
  w.put("b", [3]);
  assert.deepEqual([...w.finish()], [1, 1, 1, 3, 0, 2, 2, 1, 2]);
  const r = new ColumnReader(schema.columns, w.finish());
  assert.deepEqual([...r.values("a")], [1, 2]);
  assert.deepEqual([...r.values("b")], [3]);
});

test("a column of an unknown encoding is passed over", () => {
  const schema = new SchemaWriter();
  const w = new ColumnWriter(schema, plan("varint"));
  w.put("new", [9]);
  w.put("old", [1]);
  const later = schema.columns.map((c) => (c.name === "new" ? { ...c, encoding: "folded" } : c));
  const r = new ColumnReader(later, w.finish());
  assert.equal(r.has("new"), false);
  assert.deepEqual([...r.values("old")], [1]);
  assert.deepEqual([...r.filled("new", 2, 5)], [5, 5]);
});

test("an encoding of more words than two is unknown, whatever its last ones", () => {
  assert.equal(isKnownEncoding("delta varint"), true);
  assert.equal(isKnownEncoding("xor delta varint"), false);
});

test("floats are kept to their step, and as they are where it cannot hold them", () => {
  const schema = new SchemaWriter();
  const w = new ColumnWriter(schema, plan("signed varint", { step: 1 / 16 }));
  w.putFloats("near", Float32Array.of(1.03, -2.5));
  w.putFloats("far", Float32Array.of(1e20, 0.1));
  const r = new ColumnReader(schema.columns, w.finish());
  assert.deepEqual([...r.floats("near")], [1, -2.5]);
  assert.deepEqual([...r.floats("far")], [...Float32Array.of(1e20, 0.1)]);
});

test("only a needed column that is not known is strange", () => {
  const schema = [{ name: "gravity", encoding: "varint", needed: true }];
  assert.equal(strangeColumn(schema), "gravity");
  assert.equal(strangeColumn(schema, ["gravity"]), undefined);
  assert.equal(strangeColumn([{ name: "gravity", encoding: "varint" }]), undefined);
});
