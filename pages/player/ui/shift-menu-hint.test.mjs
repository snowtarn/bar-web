import assert from "node:assert/strict";
import { test } from "node:test";
import { HINT_KEY, opensMenuOnShift, shiftMenuHint } from "./shift-menu-hint.mjs";

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const CHROME =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SHIFT_RIGHT = { button: 2, shiftKey: true };
const RIGHT = { button: 2, shiftKey: false };
const SHIFT_LEFT = { button: 0, shiftKey: true };

// A storage in memory, as localStorage.
function memoryStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

test("only Firefox opens its menu on Shift and a right click", () => {
  assert.equal(opensMenuOnShift(FIREFOX), true);
  assert.equal(opensMenuOnShift(CHROME), false);
});

test("in Firefox the first Shift and right click shows the hint, and only that one", () => {
  const hint = shiftMenuHint({ userAgent: FIREFOX, storage: memoryStorage() });
  assert.equal(hint.press(RIGHT), false);
  assert.equal(hint.press(SHIFT_LEFT), false);
  assert.equal(hint.press(SHIFT_RIGHT), true);
  assert.equal(hint.press(SHIFT_RIGHT), false);
});

test("a hint shown once on this device is not shown again in a later game", () => {
  const storage = memoryStorage();
  shiftMenuHint({ userAgent: FIREFOX, storage }).press(SHIFT_RIGHT);
  assert.equal(shiftMenuHint({ userAgent: FIREFOX, storage }).press(SHIFT_RIGHT), false);
  assert.equal(storage.getItem(`bar-web.${HINT_KEY}`), "shown");
});

test("other browsers never show the hint", () => {
  const hint = shiftMenuHint({ userAgent: CHROME, storage: memoryStorage() });
  assert.equal(hint.press(SHIFT_RIGHT), false);
});
