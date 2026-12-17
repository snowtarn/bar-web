import assert from "node:assert/strict";
import { test } from "node:test";
import { keyCodeOf, scanCodeOf } from "./key-codes.mjs";

const key = (code, key, more = {}) => ({ code, key, shiftKey: false, ...more });
const MASK = 1 << 30;

test("a letter's scan code is its place, its key code the layout's letter", () => {
  assert.equal(scanCodeOf(key("KeyA", "a")), 4);
  assert.equal(keyCodeOf(key("KeyA", "a")), 97);
  assert.equal(keyCodeOf(key("KeyQ", "a")), 97); // AZERTY: the key in Q's place types a
  assert.equal(keyCodeOf(key("KeyA", "A", { shiftKey: true })), 97);
});

test("a digit is its digit, with Shift too", () => {
  assert.equal(scanCodeOf(key("Digit1", "1")), 30);
  assert.equal(keyCodeOf(key("Digit1", "!", { shiftKey: true })), 49);
  assert.equal(scanCodeOf(key("Digit0", "0")), 39);
});

test("Escape, Enter and Space are control characters", () => {
  assert.deepEqual(
    [keyCodeOf(key("Escape", "Escape")), scanCodeOf(key("Escape", "Escape"))],
    [27, 41],
  );
  assert.equal(keyCodeOf(key("Enter", "Enter")), 13);
  assert.equal(keyCodeOf(key("Space", " ")), 32);
});

test("a key that types nothing is its scan code with SDL's mark", () => {
  assert.equal(keyCodeOf(key("F1", "F1")), 58 | MASK);
  assert.equal(keyCodeOf(key("ShiftLeft", "Shift")), 225 | MASK);
  assert.equal(keyCodeOf(key("ArrowUp", "ArrowUp")), 82 | MASK);
});

test("punctuation is the layout's character, or a US key's when shifted", () => {
  assert.equal(keyCodeOf(key("BracketLeft", "[")), 91);
  assert.equal(keyCodeOf(key("BracketLeft", "{", { shiftKey: true })), 91);
  assert.equal(keyCodeOf(key("Backquote", "`")), 96);
});

test("an unknown key has no codes", () => {
  assert.equal(scanCodeOf(key("Lang1", "")), 0);
  assert.equal(keyCodeOf(key("Lang1", "")), 0);
});
