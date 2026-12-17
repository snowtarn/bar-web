import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLimited } from "./limited.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

test("at most `limit` items are in flight, and that many are reached", async () => {
  let inFlight = 0;
  let most = 0;
  await mapLimited([...Array(50).keys()], 8, async () => {
    inFlight++;
    most = Math.max(most, inFlight);
    await tick();
    inFlight--;
  });
  assert.equal(most, 8);
});

test("the results come in the items' order", async () => {
  const delays = [5, 1, 3, 0, 2];
  const got = await mapLimited(delays, 2, async (ms) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return ms * 10;
  });
  assert.deepEqual(got, [50, 10, 30, 0, 20]);
});

test("no items, no work", async () => {
  assert.deepEqual(await mapLimited([], 4, async () => 1), []);
});
