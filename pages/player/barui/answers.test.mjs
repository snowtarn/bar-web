import assert from "node:assert/strict";
import { test } from "node:test";
import { createAnswers, parseAnswers } from "./answers.mjs";

test("the answers are the statistics' first line, number and taken in pairs", () => {
  assert.deepEqual(parseAnswers("P 4 1 5 0\nT gui_a.lua 1"), [
    [4, true],
    [5, false],
  ]);
  assert.deepEqual(parseAnswers("T gui_a.lua 1\nP 4 1"), [], "only the first line");
  assert.deepEqual(parseAnswers(""), []);
});

test("an asked line's promise settles with its answer, once", async () => {
  const answers = createAnswers();
  const first = answers.ask();
  const second = answers.ask();
  assert.equal(second.number, first.number + 1);
  answers.take(`P ${first.number} 1 ${second.number} 0`);
  assert.equal(await first.answer, true);
  assert.equal(await second.answer, false);
  answers.take(`P ${first.number} 0`);
  assert.equal(answers.waiting(), 0);
});

test("a line asked before the answers the text carries, and missing from them, is lost", async () => {
  const answers = createAnswers();
  const lost = answers.ask();
  const later = answers.ask();
  answers.take(`P ${later.number} 1`);
  assert.equal(await lost.answer, null);
});

test("a forgotten line is not waited for", () => {
  const answers = createAnswers();
  answers.forget(answers.ask().number);
  assert.equal(answers.waiting(), 0);
});
