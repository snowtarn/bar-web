import assert from "node:assert/strict";
import { test } from "node:test";
import { bySpot, shortLabel } from "./extra-buttons.mjs";

const button = (id, spot) => ({ id, spot, label: id, icon: "flag" });
const ids = (buttons) => buttons.map((b) => b.id);

test("the bar takes three, and the menu the rest", () => {
  const { bar, menu } = bySpot([
    button("a", "bar"),
    button("b", "menu"),
    button("c", "bar"),
    button("d", "bar"),
    button("e", "bar"),
  ]);
  assert.deepEqual(ids(bar), ["a", "c", "d"]);
  assert.deepEqual(ids(menu), ["b", "e"]);
});

test("a spot nobody knows is the menu", () => {
  assert.deepEqual(ids(bySpot([button("a", "sky")]).menu), ["a"]);
});

test("a long label is cut for a phone", () => {
  assert.equal(shortLabel("Events"), "Events");
  assert.equal(shortLabel("A very long label"), "A very l…");
});
