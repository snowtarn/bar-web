import assert from "node:assert/strict";
import { test } from "node:test";
import { oneAtATime } from "./submit-box.mjs";

// Questions that stay open until `answer()`.
function openQuestions() {
  const asked = [];
  const question = oneAtATime(
    (text, current) => new Promise((answer) => asked.push({ text, current, answer })),
  );
  return { asked, question };
}

test("a link is not asked about twice while its answer is on the way", async () => {
  const { asked, question } = openQuestions();
  const first = question.ask("a");
  question.ask("a");
  assert.equal(asked.length, 1);
  asked[0].answer();
  await first;
  question.ask("b");
  assert.equal(asked[1].text, "b");
});

test("a question let go is not current any more, and the next one is", () => {
  const { asked, question } = openQuestions();
  question.ask("a");
  assert.equal(asked[0].current(), true);
  question.forget();
  question.ask("b");
  assert.equal(asked[0].current(), false);
  assert.equal(asked[1].current(), true);
});
