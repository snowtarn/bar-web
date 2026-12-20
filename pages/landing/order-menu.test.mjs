import assert from "node:assert/strict";
import { test } from "node:test";
import { movedTo, orderTitle } from "./order-menu.mjs";

test("the arrows move through the orders and wrap; Home and End go to the ends", () => {
  assert.equal(movedTo(0, "ArrowDown", 9), 1);
  assert.equal(movedTo(8, "ArrowDown", 9), 0);
  assert.equal(movedTo(0, "ArrowUp", 9), 8);
  assert.equal(movedTo(4, "Home", 9), 0);
  assert.equal(movedTo(4, "End", 9), 8);
  assert.equal(movedTo(4, "a", 9), null);
});

test("the icon names the order chosen, the default for an unknown one", () => {
  assert.equal(orderTitle("long"), "Order: Longest");
  assert.equal(orderTitle("nonsense"), "Order: Most watched");
});
