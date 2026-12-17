import assert from "node:assert/strict";
import { test } from "node:test";
import { browserOwns, forwarded, pageActions } from "./engine-keys.mjs";

const key = (code, key, more = {}) => ({ code, key, shiftKey: false, ctrlKey: false, ...more });
const CAMERA = { panLeft: ["arrowleft"], zoomIn: ["pagedown"] };

test("letters, digits and Escape go to the engine", () => {
  assert.ok(forwarded(key("KeyA", "a"), CAMERA));
  assert.ok(forwarded(key("Digit1", "1", { ctrlKey: true }), CAMERA));
  assert.ok(forwarded(key("Escape", "Escape"), CAMERA));
});

test("the camera's keys stay the page's", () => {
  assert.equal(forwarded(key("ArrowLeft", "ArrowLeft"), CAMERA), false);
  assert.equal(forwarded(key("PageDown", "PageDown"), CAMERA), false);
});

test("typing in a field stays the field's", () => {
  assert.equal(forwarded(key("KeyA", "a", { target: { tagName: "INPUT" } }), CAMERA), false);
});

const CHAT_FIELD = { tagName: "INPUT", dataset: { barChatField: "" } };
const inChat = (code, name, more = {}) => key(code, name, { target: CHAT_FIELD, ...more });

test("in BAR's chat field the keys that type nothing go to the engine", () => {
  assert.ok(forwarded(inChat("Enter", "Enter"), CAMERA));
  assert.ok(forwarded(inChat("Backspace", "Backspace"), CAMERA));
  assert.ok(forwarded(inChat("Escape", "Escape"), CAMERA));
});

test("in BAR's chat field a character, a paste and an input method's keys stay the field's", () => {
  assert.equal(forwarded(inChat("KeyA", "a"), CAMERA), false);
  assert.equal(forwarded(inChat("KeyV", "v", { ctrlKey: true }), CAMERA), false);
  assert.equal(forwarded(inChat("Insert", "Insert", { shiftKey: true }), CAMERA), false);
  assert.equal(forwarded(inChat("KeyN", "Process"), CAMERA), false);
});

test("a dead key over the game still goes to the engine", () => {
  assert.ok(forwarded(key("BracketLeft", "Dead"), CAMERA));
});

test("the browser keeps reload, full screen and its tools", () => {
  assert.ok(browserOwns(key("F5", "F5")));
  assert.ok(browserOwns(key("KeyR", "r", { ctrlKey: true })));
  assert.ok(browserOwns(key("KeyI", "I", { ctrlKey: true, shiftKey: true })));
  assert.equal(browserOwns(key("KeyR", "r")), false);
  assert.equal(forwarded(key("F11", "F11"), CAMERA), false);
});

test("a key the page cannot name for the engine is not sent", () => {
  assert.equal(forwarded(key("Lang1", ""), CAMERA), false);
});

test("the page carries out the actions its features provide, with their arguments", () => {
  const provides = (name) => name === "togglelos";
  assert.deepEqual(
    pageActions(["select AllMap++_ClearSelection_SelectAll+", "togglelos"], provides),
    [["togglelos", ""]],
  );
  assert.deepEqual(pageActions(["togglelos 1 2"], provides), [["togglelos", "1 2"]]);
});
