import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsOf } from "./words.ts";

const LITTLE_ENDIAN_ONE_TWO = [1, 0, 0, 0, 2, 0, 0, 0];

test("bytes become little-endian words, from any offset", () => {
  const unaligned = Uint8Array.of(9, ...LITTLE_ENDIAN_ONE_TWO).subarray(1);
  assert.deepEqual([...wordsOf(unaligned)], [1, 2]);
});

test("a trailing partial word is dropped", () => {
  assert.deepEqual([...wordsOf(Uint8Array.of(...LITTLE_ENDIAN_ONE_TWO, 7, 7))], [1, 2]);
});

test("the words are a copy", () => {
  const bytes = Uint8Array.of(...LITTLE_ENDIAN_ONE_TWO);
  const words = wordsOf(bytes);
  bytes[0] = 5;
  assert.equal(words[0], 1);
});
