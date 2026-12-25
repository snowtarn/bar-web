import assert from "node:assert/strict";
import { test } from "node:test";
import { answerRunning, pastGameText, reloadedInLoad, runsElsewhere } from "./past-game.mjs";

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

test("a game quit or stopped says which", () => {
  const last = (result) =>
    pastGameText(record({ result, frame: 30 * 65 }), { running: false, date }).lines.at(-1);
  assert.equal(last("quit"), "Quit at 1:05 game time.");
  assert.equal(last("crash"), "Stopped at 1:05 game time.");
});

test("a game that a reload ended says so", () => {
  const { lines } = pastGameText(record({ result: "closed", frame: 30 * 15 }), {
    running: false,
    date,
  });
  assert.equal(lines.at(-1), "The game ended at 0:15 because the page was closed or reloaded.");
});

const loads = (fields, page) =>
  reloadedInLoad(record({ result: "closed", ...fields }), {
    running: false,
    navigation: "reload",
    ...page,
  });

test("a game whose loading a reload cut short loads again", () => {
  assert.equal(loads({}), true);
});

test("a game that had begun, or whose tab died in the load, does not", () => {
  assert.equal(loads({ frame: 30 }), false);
  assert.equal(loads({ result: null }), false);
  assert.equal(loads({ result: "crash" }), false);
});

test("a visited address, or a game in another tab, does not load again", () => {
  assert.equal(loads({}, { navigation: "navigate" }), false);
  assert.equal(loads({}, { running: true }), false);
  assert.equal(reloadedInLoad(null, { running: false, navigation: "reload" }), false);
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

// The players' own limit, on a clock that only the test moves: a busy computer cannot run it out.
test("a tab playing a game answers another tab asking for it, not for another game", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const stop = answerRunning("a1");
  try {
    const other = runsElsewhere("b2");
    // Asks arrive in the order sent: with a1 answered, b2's has been passed over.
    assert.equal(await runsElsewhere("a1"), true);
    t.mock.timers.runAll();
    assert.equal(await other, false);
  } finally {
    stop();
  }
});

test("a browser that refuses the channel has no other tab playing", async () => {
  class Refused {
    constructor() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    }
  }
  answerRunning("a1", Refused)();
  assert.equal(await runsElsewhere("a1", Refused), false);
});
