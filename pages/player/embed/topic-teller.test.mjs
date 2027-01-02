import assert from "node:assert/strict";
import { test } from "node:test";
import { TopicTeller } from "./topic-teller.mjs";

function teller(now) {
  const said = [];
  const read = { time: () => now.time, view: () => now.view };
  return { said, teller: new TopicTeller(read, (topic, state) => said.push([topic, state])) };
}

test("a topic is told at once and then only when it changed", () => {
  const now = { time: { seconds: 1 }, view: { x: 0 } };
  const { said, teller: told } = teller(now);
  told.follow(["time", "nothing"]);
  told.tell();
  now.time = { seconds: 2 };
  told.tell();
  assert.deepEqual(said, [
    ["time", { seconds: 1 }],
    ["time", { seconds: 2 }],
  ]);
});

test("what is not known yet is not told", () => {
  const { said, teller: told } = teller({ time: null });
  told.follow(["time"]);
  assert.deepEqual(said, []);
});
