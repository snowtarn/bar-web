import assert from "node:assert/strict";
import { test } from "node:test";
import { progressReports } from "./progress.mjs";

test("a batch's first and last numbers are told, and one a second between", () => {
  let now = 0;
  const told = [];
  const report = progressReports(({ progress }) => told.push(progress.receivedBytes), {
    now: () => now,
  });
  for (; now < 2500; now += 100) report({ batch: 1, receivedBytes: now });
  report({ batch: 1, receivedBytes: 2500, finished: true });
  report({ batch: 2, receivedBytes: 0 });
  assert.deepEqual(told, [0, 1000, 2000, 2500, 0]);
});
