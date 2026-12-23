import assert from "node:assert/strict";
import { test } from "node:test";
import { gameAtStake, guardLeaving } from "./leave-guard.mjs";

const running = { frame: 30, finished: false, leaving: false };

// Browsers differ in which of the two they heed.
function asksOnClose(target) {
  const event = new Event("beforeunload", { cancelable: true });
  Object.defineProperty(event, "returnValue", { value: "", writable: true });
  target.dispatchEvent(event);
  assert.equal(event.defaultPrevented, Boolean(event.returnValue));
  return event.defaultPrevented;
}

test("a running game is at stake", () => {
  assert.equal(gameAtStake(running), true);
});

test("a game not started, finished or being left is not", () => {
  assert.equal(gameAtStake({ ...running, frame: 0 }), false);
  assert.equal(gameAtStake({ ...running, finished: true }), false);
  assert.equal(gameAtStake({ ...running, leaving: true }), false);
});

test("closing asks only while the game is at stake", () => {
  const target = new EventTarget();
  let atStake = true;
  guardLeaving(() => atStake, target);
  assert.equal(asksOnClose(target), true);
  atStake = false;
  assert.equal(asksOnClose(target), false);
});

test("closing asks nothing once the guard has stopped", () => {
  const target = new EventTarget();
  const stop = guardLeaving(() => true, target);
  stop();
  assert.equal(asksOnClose(target), false);
});
