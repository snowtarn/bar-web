import assert from "node:assert/strict";
import { test } from "node:test";
import { createWheelGate, GESTURE_GAP_MS } from "./wheel-gate.mjs";

// A gate whose questions wait until answered (answer(taken)); `zoomed` holds the camera's turns
// (each zooms by a factor of 2), `undone` the factors undone.
function gate({ canAsk = true } = {}) {
  const asked = [];
  const pending = [];
  const zoomed = [];
  const undone = [];
  const timers = [];
  let clock = 0;
  const wheels = createWheelGate({
    ask: (_point, notches) => {
      asked.push(notches);
      return canAsk ? new Promise((resolve) => pending.push(resolve)) : null;
    },
    zoom: (deltaY) => {
      zoomed.push(deltaY);
      return 2;
    },
    unzoom: (factor) => undone.push(factor),
    now: () => clock,
    setTimeout: (fn) => timers.push(fn),
  });
  const answer = async (taken) => {
    pending.shift()(taken);
    await Promise.resolve();
  };
  const wait = (ms) => {
    clock += ms;
  };
  const timeOut = () => {
    for (const fn of timers.splice(0)) fn();
  };
  return { wheels, asked, zoomed, undone, answer, wait, timeOut };
}

const AT = [100, 100];

test("the camera zooms at once; a turn LuaUI did not take stays zoomed", async () => {
  const { wheels, asked, zoomed, undone, answer } = gate();
  wheels.wheel(AT, -100);
  assert.deepEqual(zoomed, [-100], "no wait");
  await answer(false);
  wheels.wheel(AT, -100);
  assert.deepEqual(asked, [1, 1]);
  assert.deepEqual(zoomed, [-100, -100]);
  assert.deepEqual(undone, []);
});

test("a turn a panel took is undone; the rest of its gesture never zooms", async () => {
  const { wheels, zoomed, undone, answer } = gate();
  wheels.wheel(AT, 100);
  wheels.wheel(AT, 100);
  await answer(true);
  assert.deepEqual(undone, [4], "both turns, by the factors they zoomed");
  wheels.wheel(AT, 100);
  await answer(true);
  assert.deepEqual(zoomed, [100, 100]);
  assert.equal(wheels.counts.undone, 1);
});

test("a touchpad's gesture is asked at its first step", async () => {
  const { wheels, asked, answer, undone } = gate();
  for (const d of [4, 4, 4]) wheels.wheel(AT, d);
  assert.deepEqual(asked, [-1], "the first step is a notch");
  await answer(true);
  assert.deepEqual(undone, [8]);
});

test("a pause or a move starts a new gesture, asked again", () => {
  const { wheels, asked, wait } = gate();
  wheels.wheel(AT, 4);
  wait(GESTURE_GAP_MS + 1);
  wheels.wheel(AT, 4);
  wheels.wheel([200, 100], 4);
  assert.deepEqual(asked, [-1, -1, -1]);
});

test("a turn that could not be asked, or got no answer in time, is the camera's", async () => {
  const unasked = gate({ canAsk: false });
  unasked.wheels.wheel(AT, -100);
  assert.deepEqual(unasked.zoomed, [-100]);
  const silent = gate();
  silent.wheels.wheel(AT, -100);
  silent.timeOut();
  assert.equal(silent.wheels.counts.unanswered, 1);
  await silent.answer(true); // too late: settled already
  assert.deepEqual(silent.undone, []);
});
