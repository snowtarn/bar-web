import assert from "node:assert/strict";
import { test } from "node:test";
import { fillOf, stockOf } from "./stock.mjs";

test("a stock is one resource of a player's row", () => {
  const row = { metal: 1, metalStorage: 2, metalIncome: 3, metalExpense: 4, energy: 5 };
  assert.deepEqual(stockOf(row, "metal"), { current: 1, storage: 2, income: 3, expense: 4 });
});

test("a bar never overflows, and that of an empty store is empty", () => {
  const fill = (current, storage) => fillOf({ current, storage });
  assert.deepEqual([fill(50, 100), fill(150, 100), fill(5, 0)], [0.5, 1, 0]);
});
