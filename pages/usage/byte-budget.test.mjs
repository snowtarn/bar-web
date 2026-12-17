import assert from "node:assert/strict";
import { test } from "node:test";
import { ByteBudget } from "./byte-budget.mjs";

test("a minute's budget refuses past its bytes and starts again the next minute", () => {
  const budget = new ByteBudget({ perMinute: 100, perSession: 1000 });
  assert.equal(budget.take(60, 0), true);
  assert.equal(budget.take(60, 1000), false);
  assert.equal(budget.take(40, 2000), true);
  assert.equal(budget.take(60, 61_000), true);
});

test("the session's budget holds over every minute", () => {
  const budget = new ByteBudget({ perMinute: 100, perSession: 150 });
  assert.equal(budget.take(100, 0), true);
  assert.equal(budget.take(100, 60_000), false);
  assert.equal(budget.take(50, 120_000), true);
});
