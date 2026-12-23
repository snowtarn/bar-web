import assert from "node:assert/strict";
import { test } from "node:test";
import { runsCheck, skirmishOptions } from "./options.mjs";

const options = (query) => skirmishOptions(new URLSearchParams(query), new Map());

test("by default the page plays at game speed, to the end", () => {
  const o = options("");
  assert.deepEqual(
    [o.speed, o.orderCheck, o.stopWhenChecked, o.deadlineSeconds],
    [0, false, false, null],
  );
});

test("tests can ask for a speed, the order check and a deadline", () => {
  const o = options("speed=20&ordercheck=1&stop=checked&deadline=90");
  assert.deepEqual(
    [o.speed, o.orderCheck, o.stopWhenChecked, o.deadlineSeconds],
    [20, true, true, 90],
  );
});

test("a speed must be whole", () => {
  assert.throws(() => options("speed=fast"), /not a whole number/);
});

test("tests can ask for the plan's order of the background models", () => {
  assert.equal(options("").background, undefined);
  assert.equal(options("background=plan").background, "plan");
});

test("the action check is asked for on its own", () => {
  assert.equal(options("").actionCheck, false);
  assert.equal(options("actioncheck=1&stop=checked").actionCheck, true);
  assert.equal(options("").dataCheck, false);
  assert.equal(options("datacheck=1").dataCheck, true);
  assert.equal(options("coveragecheck=1").coverageCheck, true);
});

test("any check makes a run a check run", () => {
  assert.equal(runsCheck(options("")), false);
  assert.equal(runsCheck(options("uicheck=1")), true);
  assert.equal(runsCheck(options("chatcheck=1")), true);
  assert.equal(runsCheck(options("barbcheck=1")), true);
  assert.equal(runsCheck(options("coveragecheck=1")), true);
  assert.equal(runsCheck(options("keycheck=1")), true);
});

test("a start check asks for the frames the game must play", () => {
  assert.equal(options("").playFrames, 0);
  assert.equal(options("start=1&frames=300").playFrames, 300);
});

test("the player places the start, unless a check or autoready=1 starts the game at once", () => {
  assert.equal(options("").autoReady, false);
  assert.equal(options("autoready=1").autoReady, true);
  assert.equal(options("ordercheck=1").autoReady, true);
  assert.equal(options("placecheck=1&datacheck=1&autoready=1").autoReady, false);
});
