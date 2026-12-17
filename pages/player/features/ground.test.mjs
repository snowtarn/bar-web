import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasPoint, isClick } from "./ground.mjs";
import { inputSettings, resetInputSettings } from "./input-settings.mjs";

test("a press released where it began is a click; a drag is not", () => {
  assert.ok(isClick([10, 10], [12, 13]));
  assert.equal(isClick([10, 10], [20, 10]), false);
});

test("the player's drag threshold is how far a click may move", () => {
  inputSettings.dragThreshold = 20;
  try {
    assert.ok(isClick([10, 10], [20, 10]));
    assert.equal(isClick([10, 10], [40, 10]), false);
  } finally {
    resetInputSettings();
  }
});

test("a pointer's place is counted from the canvas's corner", () => {
  const canvas = { getBoundingClientRect: () => ({ left: 5, top: 7 }) };
  assert.deepEqual(canvasPoint(canvas, { clientX: 15, clientY: 17 }), [10, 10]);
});
