import assert from "node:assert/strict";
import { test } from "node:test";
import { KeyedRows } from "./keyed-rows.mjs";

// Rows of unit kinds whose handles record what was written to them.
function kinds() {
  let made = 0;
  return new KeyedRows(
    {
      make: (row) => ({ id: ++made, def: row.def, written: [] }),
      update: (handle, row) => handle.written.push(row.health),
    },
    (row) => row.def,
  );
}

test("a kind still selected keeps its row; only its values are written", () => {
  const rows = kinds();
  const first = rows.update([{ def: 7, health: 1 }]).handles;
  const { handles, changed } = rows.update([{ def: 7, health: 0.5 }]);
  assert.equal(handles[0], first[0]);
  assert.deepEqual(handles[0].written, [1, 0.5]);
  assert.equal(changed, false);
});

test("a new kind gets a row and a kind gone loses its own", () => {
  const rows = kinds();
  const [seven] = rows.update([{ def: 7 }, { def: 8 }]).handles;
  const { handles, changed } = rows.update([{ def: 7 }, { def: 9 }]);
  assert.equal(handles[0], seven);
  assert.deepEqual(
    handles.map((h) => h.def),
    [7, 9],
  );
  assert.equal(changed, true);
});

test("a new order is a change, with the same rows", () => {
  const rows = kinds();
  const [a, b] = rows.update([{ def: 1 }, { def: 2 }]).handles;
  const { handles, changed } = rows.update([{ def: 2 }, { def: 1 }]);
  assert.deepEqual(handles, [b, a]);
  assert.equal(changed, true);
});
