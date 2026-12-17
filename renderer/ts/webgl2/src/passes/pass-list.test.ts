import assert from "node:assert/strict";
import { test } from "node:test";
import { passSet } from "./pass-list.ts";

test("no list skips nothing", () => {
  assert.deepEqual([...passSet(null)], []);
  assert.deepEqual([...passSet("")], []);
});

test("a list names passes, spaces and empty entries ignored", () => {
  assert.deepEqual([...passSet("ground, units,,minimap")], ["ground", "units", "minimap"]);
});

test("a name that is not a pass is refused", () => {
  assert.throws(() => passSet("ground,skybox"), /skybox is not a pass/);
});
