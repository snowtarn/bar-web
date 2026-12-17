import assert from "node:assert/strict";
import { test } from "node:test";
import { closesPanel, panelSide, threadNote } from "./thread-setting.mjs";

test("the note says what the choice means", () => {
  assert.match(threadNote("auto"), /picks from this computer's cores/);
  assert.match(threadNote("4"), /uses 4 threads/);
  assert.match(threadNote("1"), /uses 1 thread\./);
});

// A wrapper holding the nodes in `inside`, and events of the kinds the panel listens to.
const wrapperOf = (...inside) => ({ contains: (node) => inside.includes(node) });
const press = (target) => ({ type: "pointerdown", target });
const key = (name) => ({ type: "keydown", key: name });

test("a press outside the settings closes them, one inside does not", () => {
  const button = {};
  const wrapper = wrapperOf(button);
  assert.equal(closesPanel(press({}), wrapper), true);
  assert.equal(closesPanel(press(button), wrapper), false);
});

test("Escape closes the settings, other keys do not", () => {
  assert.equal(closesPanel(key("Escape"), wrapperOf()), true);
  assert.equal(closesPanel(key("a"), wrapperOf()), false);
});

const at = (left, width = 100) => ({ left, right: left + width });

test("the panel opens leftwards from a button at the right, rightwards from one at the left", () => {
  assert.equal(panelSide(at(1100), 280, 1280), "right");
  assert.equal(panelSide(at(16), 280, 390), "left");
});

test("a panel that fits on neither side spans the screen", () => {
  assert.equal(panelSide(at(150), 300, 360), "both");
});
