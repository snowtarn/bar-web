import assert from "node:assert/strict";
import { test } from "node:test";
import { blockContextMenu, keepsMenu } from "./context-menu.mjs";

// An element that matches `selectors` (the ones closest() is asked about) when `field`.
const element = (field) => ({ closest: () => (field ? {} : null) });

test("text fields and links keep the browser's menu; the game's elements do not", () => {
  assert.equal(keepsMenu(element(true)), true);
  assert.equal(keepsMenu(element(false)), false);
  assert.equal(keepsMenu(null), false);
});

test("a right click on the game opens no menu until the block is stopped", () => {
  const doc = new EventTarget();
  const rightClick = () => {
    const e = Object.assign(new Event("contextmenu", { cancelable: true }));
    Object.defineProperty(e, "target", { value: element(false) });
    doc.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const stop = blockContextMenu(doc);
  assert.equal(rightClick(), true);
  stop();
  assert.equal(rightClick(), false);
});
