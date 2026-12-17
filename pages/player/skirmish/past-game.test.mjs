import assert from "node:assert/strict";
import { test } from "node:test";
import { answerRunning, pastGameText, runsElsewhere } from "./past-game.mjs";

const date = () => "16 Dec 2026, 05:12";
const record = (fields) => ({
  heading: { title: "Hooked", subtitle: "Armada against Cortex" },
  started: 0,
  result: null,
  frame: 0,
  ...fields,
});

test("a won game says so with its game time, and offers to play again", () => {
  const text = pastGameText(record({ result: "won", frame: 30 * 754 }), { running: false, date });
  assert.deepEqual(text, {
    title: "Hooked",
    lines: ["Armada against Cortex", "Started 16 Dec 2026, 05:12", "Victory at 12:34 game time."],
    again: true,
  });
});

test("a game left says when", () => {
  const left = pastGameText(record({ frame: 30 * 65 }), { running: false, date });
  assert.equal(left.lines.at(-1), "Left at 1:05 game time.");
  const early = pastGameText(record({}), { running: false, date });
  assert.equal(early.lines.at(-1), "Left before it began.");
});

test("a game another tab plays is said to run there, with no play again", () => {
  const text = pastGameText(record({}), { running: true, date });
  assert.equal(text.title, "This game is running in another tab");
  assert.equal(text.again, false);
});

test("a game not kept here offers only a new game", () => {
  const text = pastGameText(null, { running: false, date });
  assert.equal(text.title, "This game is not on this device");
  assert.equal(text.again, false);
});

test("a tab playing a game answers another tab asking for it, not for another game", async () => {
  const stop = answerRunning("a1");
  try {
    assert.equal(await runsElsewhere("a1"), true);
    assert.equal(await runsElsewhere("b2", globalThis.BroadcastChannel, 100), false);
  } finally {
    stop();
  }
});
