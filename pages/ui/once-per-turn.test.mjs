import assert from "node:assert/strict";
import { test } from "node:test";
import { oncePerTurn } from "./once-per-turn.mjs";

test("many calls in a turn act once, and the next turn's again", async () => {
  let done = 0;
  const act = oncePerTurn(() => done++);
  act();
  act();
  await null;
  assert.equal(done, 1);
  act();
  await null;
  assert.equal(done, 2);
});
