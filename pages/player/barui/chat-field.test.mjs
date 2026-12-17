import assert from "node:assert/strict";
import { test } from "node:test";
import { textLine } from "../features/key-text.mjs";
import { createChatField } from "./chat-field.mjs";

class FakeField {
  constructor() {
    Object.assign(this, { value: "", dataset: {}, style: {}, attributes: {}, listeners: {} });
    this.tagName = "INPUT";
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }
  removeEventListener(type) {
    delete this.listeners[type];
  }
  focus() {
    this.doc.activeElement = this;
  }
  blur() {
    if (this.doc.activeElement === this) this.doc.activeElement = this.doc.body;
  }
  remove() {}
}

// A field on a page whose focus is on `active` (the body when not given); the lines it sends.
function fieldOn(active = null) {
  const body = { tagName: "BODY", append: (field) => Object.assign(field, { doc }) };
  const doc = { body, activeElement: active ?? body, createElement: () => new FakeField() };
  const sent = [];
  const field = createChatField(doc, (line) => sent.push(line));
  const type = (text, more = {}) => {
    field.element.value += text;
    field.element.listeners.input({ isComposing: false, ...more });
  };
  return { doc, field, sent, type };
}

test("the field has the keyboard while BAR's chat input is open, not after", () => {
  const { doc, field } = fieldOn();
  field.set(true);
  assert.equal(doc.activeElement, field.element);
  field.set(false);
  assert.equal(doc.activeElement, doc.body);
});

test("what is typed goes to the chat as text, and the field is emptied", () => {
  const { field, sent, type } = fieldOn();
  field.set(true);
  type("h");
  type("i there"); // a paste
  assert.deepEqual(sent, [textLine("h"), textLine("i there")]);
  assert.equal(field.element.value, "");
});

test("an input method's text goes once it is finished", () => {
  const { field, sent, type } = fieldOn();
  field.set(true);
  type("にほ", { isComposing: true });
  assert.deepEqual(sent, []);
  field.element.value = "日本";
  field.element.listeners.compositionend({});
  assert.deepEqual(sent, [textLine("日本")]);
});

test("the field does not take the keyboard from another field", () => {
  const other = { tagName: "INPUT" };
  const { doc, field } = fieldOn(other);
  field.set(true);
  assert.equal(doc.activeElement, other);
});
