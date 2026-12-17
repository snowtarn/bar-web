import assert from "node:assert/strict";
import { test } from "node:test";
import { FOLLOW_START, step } from "./follow-command.mjs";

test("a building the GUI chooses becomes the page's command", () => {
  assert.equal(step(FOLLOW_START, -42, null).action, "choose");
});

test("nothing happens while both have the same building", () => {
  const { state } = step(FOLLOW_START, -42, null);
  assert.equal(step(state, -42, -42).action, null);
});

test("a building the page drops is cancelled in the GUI once", () => {
  const chosen = step(FOLLOW_START, -42, null).state;
  const cancelled = step(chosen, -42, null);
  assert.equal(cancelled.action, "cancel");
  assert.equal(step(cancelled.state, -42, null).action, null);
});

test("the page drops its building when the GUI has none", () => {
  const chosen = step(FOLLOW_START, -42, null).state;
  assert.equal(step(chosen, 0, -42).action, "drop");
});

test("an order command of the page's is left alone", () => {
  assert.equal(step(FOLLOW_START, 0, 20).action, null);
});

const orders = (id) => id < 0 || id === 10;

test("an order the GUI chooses (the order menu's Move) becomes the page's command", () => {
  const chosen = step(FOLLOW_START, 10, null, orders);
  assert.equal(chosen.action, "choose");
  assert.equal(step(chosen.state, 10, 10, orders).action, null);
});

test("once the page gave the order, the GUI drops it", () => {
  const chosen = step(FOLLOW_START, 10, null, orders).state;
  assert.equal(step(chosen, 10, null, orders).action, "cancel");
});

test("an order the GUI dropped is dropped by the page; one the page chose itself stays", () => {
  const chosen = step(FOLLOW_START, 10, null, orders).state;
  assert.equal(step(chosen, 0, 10, orders).action, "drop");
  assert.equal(step(FOLLOW_START, 0, 10, orders).action, null);
});

test("a GUI command the page cannot give is not followed", () => {
  assert.equal(step(FOLLOW_START, 70, null, orders).action, null);
});
