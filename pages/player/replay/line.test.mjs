import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeClock } from "../../../tests/fixtures/player/fake-line.mjs";
import { createLine, Stalled } from "./line.mjs";

const never = () => new Promise(() => {});

function lineOf(states = []) {
  const clock = fakeClock();
  const onState = (state) => states.push(state);
  const line = createLine({ stallMs: 20_000, lostMs: 8000, timer: clock.timer, onState });
  return { clock, line };
}

test("a starved request waits for as long as others get bytes", async () => {
  const { clock, line } = lineOf();
  let given = false;
  const starved = line.within(never()).catch((error) => {
    given = error;
  });
  for (let s = 0; s < 300; s += 10) {
    await clock.pass(10_000);
    line.heard();
  }
  assert.equal(given, false);
  await clock.pass(20_000);
  await starved;
  assert.ok(given instanceof Stalled);
});

test("a silent line gives up all its requests at once", async () => {
  const { clock, line } = lineOf();
  const all = Promise.allSettled([line.within(never()), line.within(never())]);
  await clock.pass(20_000);
  assert.deepEqual(
    (await all).map((r) => r.reason.message),
    ["no bytes for 20 s", "no bytes for 20 s"],
  );
});

test("the line is told lost after a silence, once, and back with the next byte", async () => {
  const states = [];
  const { clock, line } = lineOf(states);
  const leave = line.enter();
  await clock.pass(7000);
  assert.deepEqual(states, []);
  await clock.pass(60_000);
  assert.deepEqual(states, ["lost"]);
  line.heard();
  assert.deepEqual(states, ["lost", "back"]);
  leave();
});

test("a line with no file to come is not lost", async () => {
  const states = [];
  const { clock, line } = lineOf(states);
  line.enter()();
  await clock.pass(60_000);
  assert.deepEqual(states, []);
});
