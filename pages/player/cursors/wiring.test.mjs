import assert from "node:assert/strict";
import { test } from "node:test";
import { cursorSettings } from "./wiring.mjs";

const settings = (query) => cursorSettings(new URLSearchParams(query));

test("cursors and their names start as chosen in the address, else by default", () => {
  assert.deepEqual(settings(""), { on: true, names: true });
  assert.deepEqual(settings("cursors=0&cursornames=0"), { on: false, names: false });
  assert.deepEqual(settings("cursors=1&cursornames=1"), { on: true, names: true });
  assert.deepEqual(settings("cursors=yes").on, true);
});
