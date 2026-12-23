import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as settled } from "node:timers/promises";
import { pollEvery } from "./polling.mjs";

test("a poll that still waits for its answer is not asked again", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const answers = [];
  const stop = pollEvery(100, () => new Promise((resolve) => answers.push(resolve)));
  t.mock.timers.tick(300);
  assert.equal(answers.length, 1);
  answers[0]();
  await settled();
  t.mock.timers.tick(100);
  assert.equal(answers.length, 2);
  stop();
});

test("a poll that answers false is the last", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let polls = 0;
  pollEvery(100, async () => {
    polls++;
    return polls < 2;
  });
  await settled();
  t.mock.timers.tick(100);
  await settled();
  t.mock.timers.tick(100);
  assert.equal(polls, 2);
});
