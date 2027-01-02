import assert from "node:assert/strict";
import { test } from "node:test";
import { Silent, watchdog } from "./watchdog.mjs";

function started() {
  let tick;
  const errors = [];
  const timer = {
    set(fn) {
      tick = fn;
    },
    clear() {
      tick = () => {};
    },
  };
  const dog = watchdog((error) => errors.push(error), { ticks: 3, timer });
  const ticks = (n) => {
    for (let i = 0; i < n; i++) tick();
  };
  return { dog, errors, tick: ticks };
}

test("work that says nothing is ended once", () => {
  const { errors, tick } = started();
  tick(2);
  assert.equal(errors.length, 0);
  tick(5);
  assert.equal(errors.length, 1);
  assert.ok(errors[0] instanceof Silent);
});

test("a word starts the count anew, and a stopped watchdog is quiet", () => {
  const { dog, errors, tick } = started();
  tick(2);
  dog.heard();
  tick(2);
  dog.stop();
  tick(5);
  assert.equal(errors.length, 0);
});
