import assert from "node:assert/strict";
import { test } from "node:test";
import { isToggleKey } from "./frame-info.mjs";

const press = (extra) => ({ code: "KeyF", ctrlKey: true, shiftKey: true, ...extra });

test("Ctrl+Shift+F toggles the information", () => {
  assert.equal(isToggleKey(press({})), true);
});

test("F alone, with Ctrl alone, or with another modifier added, does not", () => {
  assert.equal(isToggleKey(press({ shiftKey: false })), false);
  assert.equal(isToggleKey(press({ ctrlKey: false })), false);
  assert.equal(isToggleKey(press({ altKey: true })), false);
  assert.equal(isToggleKey(press({ code: "KeyG" })), false);
});
