import assert from "node:assert/strict";
import { test } from "node:test";
import { Tail } from "./tail.mjs";

test("the text is the lines, oldest first", () => {
  const tail = new Tail();
  tail.push("a");
  tail.push("b");
  assert.equal(tail.text(), "a\nb");
});

test("only the newest lines are kept", () => {
  const tail = new Tail({ maxLines: 2 });
  for (const line of ["a", "b", "c"]) tail.push(line);
  assert.equal(tail.text(), "b\nc");
});

test("a long line is cut", () => {
  const tail = new Tail({ maxLineChars: 3 });
  tail.push("abcdef");
  assert.equal(tail.text(), "abc…");
});

test("the character budget drops the oldest lines first", () => {
  const tail = new Tail({ maxChars: 7 });
  for (const line of ["aaaa", "bbb", "cc"]) tail.push(line);
  assert.equal(tail.text(), "bbb\ncc");
});

test("an empty tail has no text", () => {
  assert.equal(new Tail().text(), "");
});
