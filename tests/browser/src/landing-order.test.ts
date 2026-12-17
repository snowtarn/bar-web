import assert from "node:assert/strict";
import { test } from "node:test";
import { orderProblem } from "./landing-order.ts";

test("an order chosen from the menu must be in the address and show cards", () => {
  const shown = { sort: "long", cards: 24, label: "Order: Longest" };
  assert.equal(orderProblem(shown, "long"), null);
  assert.match(orderProblem({ ...shown, sort: null }, "long") ?? "", /did not choose long/);
  assert.match(orderProblem({ ...shown, cards: 0 }, "long") ?? "", /no cards/);
});
