import assert from "node:assert/strict";
import { test } from "node:test";
import { readField, writeRecord } from "./record-fields.ts";
import { DetailsAnswer, UnitDefRecord, UnitRecord } from "./render-interface.generated.ts";

const viewOf = (bytes: number) => new DataView(new ArrayBuffer(bytes));

test("small fields land in their bytes, little-endian", () => {
  const view = viewOf(UnitRecord.bytes);
  writeRecord(view, 0, "UnitRecord", { id: 7, unitDefId: 0x1234, team: 2, flags: 5 });
  assert.equal(view.getUint32(4, true), 0x05021234);
  assert.equal(readField(view, 0, "UnitRecord", "team"), 2);
});

test("arrays and field groups take one value each", () => {
  const view = viewOf(UnitRecord.bytes);
  writeRecord(view, 0, "UnitRecord", { x: 1.5, orientation: [1, -2, 3, -4] });
  assert.deepEqual(readField(view, 0, "UnitRecord", "orientation", 4), [1, -2, 3, -4]);
  assert.equal(readField(view, 0, "UnitRecord", "x"), 1.5);
});

test("strings are NUL-padded and cut to their field, one per element of a string array", () => {
  const view = viewOf(UnitDefRecord.bytes);
  writeRecord(view, 0, "UnitDefRecord", { name: "x".repeat(40), textures: ["a.dds", "b.dds"] });
  assert.equal(readField(view, 0, "UnitDefRecord", "name"), "x".repeat(31));
  assert.deepEqual(readField(view, 0, "UnitDefRecord", "textures", 2), ["a.dds", "b.dds"]);
});

test("embedded records are written field by field", () => {
  const view = viewOf(DetailsAnswer.bytes);
  writeRecord(view, 0, "DetailsAnswer", { commands: [{ id: -3 }, { id: 9, params: [1, 2] }] });
  assert.equal(view.getInt32(DetailsAnswer.commands, true), -3);
  assert.equal(view.getInt32(DetailsAnswer.commands + 32 + 0, true), 9);
  assert.equal(view.getFloat32(DetailsAnswer.commands + 32 + 16, true), 2);
});

test("an unknown field is refused", () => {
  assert.throws(() => writeRecord(viewOf(32), 0, "UnitRecord", { heading: 1 }), /no field heading/);
});
