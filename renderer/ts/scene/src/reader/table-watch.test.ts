import assert from "node:assert/strict";
import { test } from "node:test";
import { TableWatch } from "./table-watch.ts";

// A table whose sequence and read result the test sets; counts the reads.
function table() {
  const state = { sequence: 0, value: "v0" as string | null, reads: 0 };
  const watch = new TableWatch(
    () => state.sequence,
    () => {
      state.reads++;
      return state.value;
    },
  );
  return { state, watch };
}

test("the first poll reads the table; later polls only when its sequence changed", () => {
  const { state, watch } = table();
  assert.deepEqual([watch.poll(), watch.poll()], ["v0", null]);
  state.sequence = 2;
  state.value = "v2";
  assert.deepEqual([watch.poll(), watch.poll(), state.reads], ["v2", null, 2]);
});

test("a table being written (odd sequence) is not read", () => {
  const { state, watch } = table();
  state.sequence = 3;
  assert.deepEqual([watch.poll(), state.reads], [null, 0]);
});

test("a read that fails (torn) is tried again at the next poll", () => {
  const { state, watch } = table();
  state.value = null;
  assert.equal(watch.poll(), null);
  state.value = "v0";
  assert.deepEqual([watch.poll(), state.reads], ["v0", 2]);
});
