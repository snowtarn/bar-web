import assert from "node:assert/strict";
import { test } from "node:test";
import { definition } from "./assets.ts";
import { changedRecords } from "./recording.ts";

// A table: 16-byte header (sequence, count, recordBytes, recordsOffset), then records.
function table(records: Uint8Array[], recordBytes: number): Uint8Array {
  const out = new Uint8Array(16 + records.length * recordBytes);
  new Uint32Array(out.buffer, 0, 4).set([2, records.length, recordBytes, 16]);
  for (const [i, r] of records.entries()) out.set(r, 16 + i * recordBytes);
  return out;
}

test("changedRecords names the records that differ", () => {
  const before = table([Uint8Array.of(1, 2), Uint8Array.of(3, 4), Uint8Array.of(5, 6)], 2);
  const after = table([Uint8Array.of(1, 2), Uint8Array.of(3, 9), Uint8Array.of(5, 6)], 2);
  assert.deepEqual(changedRecords(before, after), [1]);
});

test("a definition's model and textures are read from its record", () => {
  const record = new Uint8Array(256);
  new DataView(record.buffer).setUint32(4, 3, true);
  record.set(new TextEncoder().encode("armpw.s3o"), 64);
  record.set(new TextEncoder().encode("arm_color.dds"), 160);
  record.set(new TextEncoder().encode("arm_other.dds"), 208);
  const t = table([new Uint8Array(256), record], 256);
  assert.deepEqual(definition(t, 1), {
    model: "armpw.s3o",
    textures: ["arm_color.dds", "arm_other.dds"],
    flags: 3,
  });
  assert.equal(definition(t, 2), null);
});
