import assert from "node:assert/strict";
import { test } from "node:test";
import { isDoubleClick, kindSelection } from "./double-click.mjs";
import { DEFAULT_DOUBLE_CLICK_MS, inputSettings, resetInputSettings } from "./input-settings.mjs";

const DOUBLE_CLICK_MS = DEFAULT_DOUBLE_CLICK_MS;

test("two clicks on the same unit within BAR's double click time are a double click", () => {
  assert.ok(isDoubleClick({ unit: 5, ms: 1000 }, 5, 1000 + DOUBLE_CLICK_MS));
  assert.equal(isDoubleClick({ unit: 5, ms: 1000 }, 5, 1001 + DOUBLE_CLICK_MS), false); // too slow
  assert.equal(isDoubleClick({ unit: 5, ms: 1000 }, 6, 1100), false); // another unit
  assert.equal(isDoubleClick({ unit: -1, ms: 1000 }, -1, 1100), false); // the ground
  assert.equal(isDoubleClick(null, 5, 1100), false);
});

test("the player's double click time is the limit", () => {
  inputSettings.doubleClickMs = 400;
  try {
    assert.ok(isDoubleClick({ unit: 5, ms: 1000 }, 5, 1400));
    assert.equal(isDoubleClick({ unit: 5, ms: 1000 }, 5, 1401), false);
  } finally {
    resetInputSettings();
  }
});

// Units 1 to 6: 1, 2 and 5 of kind "pawn", the rest "tick".
const kindOf = (id) => ([1, 2, 5].includes(id) ? "pawn" : "tick");

test("a double click selects the unit's kind among the candidates, in place of the selection", () => {
  assert.deepEqual(kindSelection([3], 2, [1, 2, 3, 4, 5], kindOf), [1, 2, 5]);
  assert.deepEqual(kindSelection([3], 2, [2, 3], kindOf), [2]); // the others are off screen
});

test("with Shift or Ctrl the kind is added to the selection", () => {
  assert.deepEqual(kindSelection([3], 2, [1, 2, 5], kindOf, { shiftKey: true }), [3, 1, 2, 5]);
  assert.deepEqual(kindSelection([3, 1], 2, [1, 2, 5], kindOf, { ctrlKey: true }), [3, 1, 2, 5]);
});
