import assert from "node:assert/strict";
import { test } from "node:test";
import { retryWhileFailing } from "./ground-retry.mjs";

test("a failed ground is tried again after each wait until it loads", async () => {
  let failed = true;
  const waits = [];
  let tries = 0;
  const retry = async () => {
    tries++;
    failed = tries < 2;
  };
  await retryWhileFailing(
    () => failed,
    retry,
    [10, 60, 300],
    async (ms) => waits.push(ms),
  );
  assert.deepEqual([tries, waits], [2, [10, 60]]);
});

test("a ground that loaded is not tried again", async () => {
  let tries = 0;
  await retryWhileFailing(
    () => false,
    async () => tries++,
    [10],
    async () => {},
  );
  assert.equal(tries, 0);
});
