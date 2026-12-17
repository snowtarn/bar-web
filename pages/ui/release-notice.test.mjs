import assert from "node:assert/strict";
import { test } from "node:test";
import { whenQuiet } from "./release-notice.mjs";

// A clock whose timer runs when ticked.
function clock() {
  const timers = new Map();
  let next = 1;
  return {
    every: (fn) => {
      timers.set(next, fn);
      return next++;
    },
    stopEvery: (id) => timers.delete(id),
    tick: () => {
      for (const fn of [...timers.values()]) fn();
    },
    running: () => timers.size,
  };
}

test("with nothing going on the notice shows at once", () => {
  let shown = 0;
  whenQuiet(
    () => false,
    () => shown++,
    clock(),
  );
  assert.equal(shown, 1);
});

test("during a game the notice waits, and shows once the game is over", () => {
  const c = clock();
  let playing = true;
  let shown = 0;
  whenQuiet(
    () => playing,
    () => shown++,
    c,
  );
  c.tick();
  assert.equal(shown, 0);
  playing = false;
  c.tick();
  c.tick();
  assert.equal(shown, 1);
  assert.equal(c.running(), 0);
});
