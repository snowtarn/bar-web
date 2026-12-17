import assert from "node:assert/strict";
import { test } from "node:test";
import { createWheelNotches } from "./wheel-notches.mjs";

test("a mouse wheel's notch is one notch, up when turned away", () => {
  const wheel = createWheelNotches();
  assert.equal(wheel.take(-100), 1);
  assert.equal(wheel.take(100), -1);
  assert.equal(wheel.take(300), -3);
});

test("a touchpad's small steps add up to a notch", () => {
  const wheel = createWheelNotches();
  assert.deepEqual(
    [40, 40, 40].map((d) => wheel.take(d)),
    [0, 0, -1],
  );
});

test("lines and pages count as the browser reports them", () => {
  const wheel = createWheelNotches();
  assert.equal(wheel.take(-3, 1), 1);
  assert.equal(wheel.take(1, 2), -1);
});

test("a gesture's first step is a notch at once; the next comes a notch's turn after it", () => {
  const wheel = createWheelNotches();
  wheel.start();
  assert.deepEqual(
    [0, 10, 40, 40, 40, 40, 40].map((d) => wheel.take(d)),
    [0, -1, 0, 0, 0, 0, -1],
  );
  wheel.start();
  assert.equal(wheel.take(-250), 2, "a step of whole notches is as it is");
});
