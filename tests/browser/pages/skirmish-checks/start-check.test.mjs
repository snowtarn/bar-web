import assert from "node:assert/strict";
import { test } from "node:test";
import { framesPlayed } from "./start-check.mjs";

test("a game that starts and plays its frames passes", async () => {
  let frame = -1;
  const timer = setInterval(() => (frame += 10), 5);
  const result = await framesPlayed(() => frame, 30, 1000);
  clearInterval(timer);
  assert.ok(result.played >= 30);
  assert.equal(result.error, undefined);
});

test("a game that stays before its first frame fails at the limit", async () => {
  const result = await framesPlayed(() => -1, 30, 50);
  assert.equal(result.played, -1);
  assert.match(result.error, /did not start within 0.05 s .*frame -1/);
});
