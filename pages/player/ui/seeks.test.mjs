import assert from "node:assert/strict";
import { test } from "node:test";
import { seekToFight, stepTarget } from "./seeks.mjs";
import { Toggle, UndoStack } from "./toggle.mjs";

const replay = { first: 0, last: 3000, perSecond: 30 };

test("a step moves by its seconds at the replay's frame rate", () => {
  assert.equal(stepTarget(replay, 900, -5), 750);
  assert.equal(stepTarget(replay, 900, 1), 930);
});

test("a step stops at the replay's ends", () => {
  assert.equal(stepTarget(replay, 60, -5), 0);
  assert.equal(stepTarget(replay, 2990, 1), 3000);
});

// A page at `frame` of a replay whose one fight is in its 100th second.
function pageAt(frame) {
  const damage = new Array(200).fill(0).with(100, 50);
  const page = { frame, said: [] };
  page.ctx = {
    stats: {
      frames: { first: 0, last: 6000, perSecond: 30 },
      binFrames: 30,
      damageTaken: [damage],
    },
    seekToggle: new Toggle(),
    undo: new UndoStack(),
    toasts: { show: ({ text }) => page.said.push(text) },
    bar: { frame: () => page.frame, seek: (to) => (page.frame = to), poke() {} },
  };
  return page;
}

test("the next fight is sought, and Escape's undo goes back to where it was asked", () => {
  const page = pageAt(300);
  seekToFight(page.ctx);
  assert.ok(page.frame > 80 * 30 && page.frame < 100 * 30);
  page.ctx.undo.undoLatest();
  assert.equal(page.frame, 300);
});

test("after the last fight the page says so and stays", () => {
  const page = pageAt(4500);
  seekToFight(page.ctx);
  assert.equal(page.frame, 4500);
  assert.deepEqual(page.said, ["No more fights in this replay"]);
});

test("without statistics the page stays and says nothing of the fights", () => {
  const page = pageAt(300);
  page.ctx.stats = null;
  seekToFight(page.ctx);
  assert.equal(page.frame, 300);
  assert.deepEqual(page.said, []);
});
