import assert from "node:assert/strict";
import { test } from "node:test";
import { nextLook, untilShown } from "./waits.mjs";

const page = (visibilityState) => Object.assign(new EventTarget(), { visibilityState });

test("a page in view waits for nothing", () => untilShown(page("visible")));

test("a hidden page waits until it is shown", async () => {
  const doc = page("hidden");
  let shown = false;
  const waiting = untilShown(doc).then(() => {
    shown = true;
  });
  doc.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(shown, false);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  await waiting;
  assert.equal(shown, true);
});

// A page's animation frames and timers, each called by hand; `ended` names what was cancelled.
function fakeClock() {
  const clock = { ended: [] };
  const env = {
    requestAnimationFrame: (callback) => {
      clock.frame = callback;
      return "frame";
    },
    setTimeout: (callback) => {
      clock.timer = callback;
      return "timer";
    },
    cancelAnimationFrame: (id) => clock.ended.push(id),
    clearTimeout: (id) => clock.ended.push(id),
  };
  return { clock, env };
}

test("a page looks again with the next animation frame, and the timer ends", async () => {
  const { clock, env } = fakeClock();
  const looked = nextLook(env);
  clock.frame();
  await looked;
  assert.ok(clock.ended.includes("timer"));
});

test("a hidden page, which gets no animation frame, looks again after a while", async () => {
  const { clock, env } = fakeClock();
  const looked = nextLook(env);
  clock.timer();
  await looked;
  assert.ok(clock.ended.includes("frame"));
});
