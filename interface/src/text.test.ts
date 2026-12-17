import assert from "node:assert/strict";
import { test } from "node:test";
import { upperSnake, wrap } from "./text.ts";

test("text wraps at word boundaries", () => {
  assert.deepEqual(wrap("one two three four", 9), ["one two", "three", "four"]);
  assert.deepEqual(wrap("", 9), []);
});

test("member names become C++ constant names", () => {
  assert.equal(upperSnake("ModelKnown"), "MODEL_KNOWN");
  assert.equal(upperSnake("Ai"), "AI");
  assert.equal(upperSnake("FirstTier2"), "FIRST_TIER2");
});
