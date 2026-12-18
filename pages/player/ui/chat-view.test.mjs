import assert from "node:assert/strict";
import { test } from "node:test";
import { mountChatView } from "./chat-view.mjs";

// A stand-in for the few DOM calls the view makes while it is built.
class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.dataset = {};
    this.children = [];
    this.classList = { add() {} };
    this.className = "";
    this.hidden = false;
    this.listeners = {};
  }
  setAttribute() {}
  append(...nodes) {
    this.children.push(...nodes);
  }
  addEventListener(kind, listener) {
    this.listeners[kind] = listener;
  }
}
globalThis.document ??= {
  createElement: (tag) => new FakeElement(tag),
  createElementNS: (_, tag) => new FakeElement(tag),
};

const source = (fields = {}) => ({
  lines: () => [],
  frame: () => 0,
  spoilers: () => false,
  onClose() {},
  ...fields,
});
const nowHandle = (root) => root.children[0].children.find((e) => e.className === "jump-now");

test("a replay's chat follows again and hides its now handle", () => {
  const root = new FakeElement("div");
  const view = mountChatView(root, source());
  nowHandle(root).hidden = false;
  view.follow();
  assert.equal(nowHandle(root).hidden, true);
});

test("a live game's chat, which has no now handle, follows again", () => {
  const root = new FakeElement("div");
  const view = mountChatView(root, source({ send() {}, sendHint: "Say" }));
  assert.equal(nowHandle(root), undefined);
  assert.doesNotThrow(() => view.follow());
});
