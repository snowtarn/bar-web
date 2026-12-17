import assert from "node:assert/strict";
import { test } from "node:test";
import { cString, headerTable, tableAt } from "./block-tables.ts";

// A block whose header word at 0 points to a table at 16: 3 records of 8 bytes, from 32.
function blockWithTable(): DataView {
  const view = new DataView(new ArrayBuffer(64));
  view.setUint32(0, 16, true);
  view.setUint32(16 + 4, 3, true);
  view.setUint32(16 + 8, 8, true);
  view.setUint32(16 + 12, 16, true);
  return view;
}

test("a fixed-length field's text ends at its first zero", () => {
  assert.equal(cString(new TextEncoder().encode("abc\0def")), "abc");
  assert.equal(cString(new TextEncoder().encode("abc")), "abc");
});

test("a table's records follow its header's count, size and offset", () => {
  const table = tableAt(blockWithTable(), 16);
  assert.equal(table.count, 3);
  assert.equal(table.recordAt(0), 32);
  assert.equal(table.recordAt(2), 48);
});

test("a header field of 0 names no table", () => {
  assert.equal(headerTable(blockWithTable(), 4), null);
  assert.equal(headerTable(blockWithTable(), 0)?.count, 3);
});
