import assert from "node:assert/strict";
import { test } from "node:test";
import { unitStates } from "./unit-states.mjs";

test("no state is asked for: none is set", () => {
  assert.deepEqual(unitStates(null, [1, 2]), []);
});

test("every unit in one state, or in each by turns", () => {
  assert.ok(unitStates("cloaked", [1, 2]).every((s) => s.cloaked));
  const mixed = unitStates("mixed", [5, 6, 7, 8, 9]);
  assert.deepEqual(
    mixed.map((s) => [s.id, s.paralysis, s.cloaked]),
    [
      [5, 0, false],
      [6, 0.7, false],
      [7, 1.4, false],
      [8, 0, true],
      [9, 0, false],
    ],
  );
});

test("an unknown state is refused", () => {
  assert.throws(() => unitStates("asleep", [1]), /no state named asleep/);
});
