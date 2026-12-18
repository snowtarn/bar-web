import assert from "node:assert/strict";
import { test } from "node:test";
import { stepTarget } from "./seeks.mjs";

const replay = { first: 0, last: 3000, perSecond: 30 };

test("a step moves by its seconds at the replay's frame rate", () => {
  assert.equal(stepTarget(replay, 900, -5), 750);
  assert.equal(stepTarget(replay, 900, 1), 930);
});

test("a step stops at the replay's ends", () => {
  assert.equal(stepTarget(replay, 60, -5), 0);
  assert.equal(stepTarget(replay, 2990, 1), 3000);
});
