import assert from "node:assert/strict";
import { test } from "node:test";
import { createLatestRequest } from "./latest-request.mjs";

// A data source whose requests the test answers one by one, and a clock the test sets.
function setup() {
  const asked = [];
  const answers = [];
  const clock = { ms: 0 };
  const latest = createLatestRequest({
    request: (text, options) =>
      new Promise((resolve) => asked.push({ text, options, answer: () => resolve(`=${text}`) })),
    onAnswer: (text) => answers.push(text),
    now: () => clock.ms,
  });
  const answerNext = async () => {
    asked.find((a) => !a.done).answer();
    asked.find((a) => !a.done).done = true;
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { latest, asked, answers, clock, answerNext };
}

test("while a request waits only the latest wish is kept, and asked when it is answered", async () => {
  const { latest, asked, answers, answerNext } = setup();
  latest.ask("a");
  latest.ask("b");
  latest.ask("c", 32);
  assert.deepEqual(
    asked.map((a) => a.text),
    ["a"],
  );
  await answerNext();
  assert.deepEqual(
    asked.map((a) => [a.text, a.options]),
    [
      ["a", 0],
      ["c", 32],
    ],
  );
  await answerNext();
  assert.deepEqual(answers, ["=a", "=c"]);
  assert.deepEqual(latest.stats(), { asked: 2, answered: 2, failed: 0, waitMs: 0, maxWaitMs: 0 });
});

test("the same wish is asked again only after the refresh time", async () => {
  const { latest, asked, clock, answerNext } = setup();
  latest.ask("a");
  await answerNext();
  latest.ask("a");
  assert.equal(asked.length, 1);
  clock.ms = 200;
  latest.ask("a");
  assert.equal(asked.length, 2);
});

test("failed requests are counted and the next wish is still asked", async () => {
  const asked = [];
  const latest = createLatestRequest({
    request(text) {
      asked.push(text);
      return Promise.reject(new Error("no"));
    },
    onAnswer: () => {},
  });
  latest.ask("a");
  latest.ask("b");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(asked, ["a", "b"]);
  assert.equal(latest.stats().failed, 2);
});
