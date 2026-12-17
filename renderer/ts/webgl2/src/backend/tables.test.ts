import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { TABLE_WIDTH, TableTexture, tableRows } from "./tables.ts";

test("a table takes full rows and a partial last one", () => {
  assert.deepEqual(tableRows(2 * TABLE_WIDTH + 5), [2, 5]);
  assert.deepEqual(tableRows(TABLE_WIDTH), [1, 0]);
});

// The rows written: [first row, width, rows, first float].
const writes = (calls: ReturnType<typeof fakeGl>["calls"]) =>
  argsOf(calls, "texSubImage2D").map((a) => [a[3], a[4], a[5], a[9]]);

test("a table is written as its full rows, then the rest of the last", () => {
  const { gl, calls } = fakeGl();
  new TableTexture(gl, 2000).set(new Float32Array((TABLE_WIDTH + 3) * 4));
  assert.deepEqual(writes(calls), [
    [0, TABLE_WIDTH, 1, 0],
    [1, 3, 1, TABLE_WIDTH * 4],
  ]);
  assert.equal(argsOf(calls, "texStorage2D").length, 1);
});

test("a table that outgrows its texture gets a new one", () => {
  const { gl, calls } = fakeGl();
  const table = new TableTexture(gl, 1);
  const before = table.texture;
  table.set(new Float32Array((TABLE_WIDTH + 1) * 4));
  assert.notEqual(table.texture, before);
  assert.deepEqual(
    argsOf(calls, "texStorage2D").map((a) => a.slice(3)),
    [
      [TABLE_WIDTH, 1],
      [TABLE_WIDTH, 2],
    ],
  );
  assert.equal(table.texels, TABLE_WIDTH + 1);
});
