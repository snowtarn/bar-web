import assert from "node:assert/strict";
import { test } from "node:test";
import { dismissOnPress } from "./dismiss.mjs";

function shown() {
  const doc = new EventTarget();
  const view = { hidden: false };
  dismissOnPress(view, doc);
  return { doc, view };
}

function key(doc, name) {
  doc.dispatchEvent(Object.assign(new Event("keydown"), { key: name }));
}

test("any press hides the view", () => {
  const { doc, view } = shown();
  doc.dispatchEvent(new Event("pointerdown"));
  assert.equal(view.hidden, true);
});

test("Escape hides the view", () => {
  const { doc, view } = shown();
  key(doc, "Escape");
  assert.equal(view.hidden, true);
});

test("other keys leave the view", () => {
  const { doc, view } = shown();
  key(doc, "a");
  assert.equal(view.hidden, false);
});

test("an Escape that hid the view goes no further, one with nothing to hide does", () => {
  const { doc } = shown();
  const press = () => {
    const e = Object.assign(new Event("keydown", { bubbles: true }), { key: "Escape" });
    doc.dispatchEvent(e);
    return e.cancelBubble;
  };
  assert.equal(press(), true);
  assert.equal(press(), false);
});
