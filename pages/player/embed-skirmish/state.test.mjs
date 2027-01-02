import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedMessage } from "../embed/messages.mjs";
import { fakeRun } from "./fake-run.mjs";
import { FROM_SKIRMISH, TOPICS } from "./protocol.mjs";
import { topicsOf } from "./state.mjs";

test("every topic is as the protocol says", () => {
  const read = topicsOf(fakeRun().run);
  assert.deepEqual(Object.keys(read), TOPICS);
  for (const topic of TOPICS) {
    const message = { type: topic, ...read[topic]() };
    assert.deepEqual(checkedMessage(FROM_SKIRMISH, message), message);
  }
});

test("the time is the game's, and the economy the player's own", () => {
  const read = topicsOf(fakeRun().run);
  assert.deepEqual(read.time(), { seconds: 3, speed: 1, paused: false });
  const { metal, metalIncome } = read.economy();
  assert.deepEqual({ metal, metalIncome }, { metal: 500, metalIncome: 2.04 });
});

test("no economy is told while the engine writes it", () => {
  const { run } = fakeRun();
  run.viewer.teamStates = () => null;
  assert.equal(topicsOf(run).economy(), null);
});
