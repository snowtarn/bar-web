import assert from "node:assert/strict";
import { test } from "node:test";
import { emitTs, tsValue } from "./emit-ts.ts";
import { sample } from "./tests/definitions.ts";

const module = emitTs(sample());

/** The generated module's exports, by evaluating it (it is plain values). */
async function exports(source: string): Promise<Record<string, unknown>> {
  const url = `data:text/javascript,${encodeURIComponent(source.replaceAll(" as const", ""))}`;
  return import(url);
}

test("a record is its fields' byte offsets and its size; strings say their length", async () => {
  const { Sample } = await exports(module);
  assert.deepEqual(Sample, {
    id: 0,
    kind: 4,
    team: 6,
    flags: 7,
    x: 8,
    y: 12,
    slots: 16,
    name: 20,
    nameBytes: 8,
    bytes: 32,
  });
});

test("flag sets and constants keep their names", async () => {
  const values = await exports(module);
  assert.deepEqual(values.SampleFlags, { Live: 1, Gone: 2 });
  assert.equal(values.SLOTS, 2);
});

test("large bit patterns are hexadecimal", () => {
  assert.equal(tsValue(0x80000000), "0x80000000");
  assert.equal(tsValue(255), "255");
  assert.equal(tsValue(Math.PI / 32768), String(Math.PI / 32768));
});
