import assert from "node:assert/strict";
import { test } from "node:test";
import { catchUpText, watchCatchUp } from "./catch-up.mjs";

test("catching up while the engine skips its sleeps, nothing said otherwise", () => {
  const counts = (skipped) => ({ skipped, slept: 0 });
  assert.equal(catchUpText(counts(10), counts(250), 1800), "Catching up with the game: 1:00");
  assert.equal(catchUpText(counts(250), counts(250), 1830), "");
  assert.equal(catchUpText(null, null, 0), ""); // a build without the switch
});

test("the end of a catch-up is told with the seconds it took", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let skipped = 0;
  let time = 0;
  const sleep = { set() {}, counts: () => ({ skipped, slept: 0 }) };
  const told = [];
  const timer = watchCatchUp(sleep, { textContent: "" }, () => 0, 1000, {
    onCaughtUp: (seconds) => told.push(seconds),
    clock: () => time,
  });
  const tick = (skips, ms) => {
    skipped += skips;
    time += ms;
    t.mock.timers.tick(1000);
  };
  tick(50, 1000); // skipping begins
  tick(50, 4000);
  assert.deepEqual(told, []);
  tick(0, 5000); // no more skipping: caught up, 9 s after it began at 1 s
  assert.deepEqual(told, [9]);
  clearInterval(timer);
});
