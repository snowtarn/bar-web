import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLayout, layoutOf } from "./keyboard-layout.mjs";

const map = (keys) => new Map(Object.entries(keys));
const QWERTY = { KeyQ: "q", KeyW: "w", KeyY: "y", KeyZ: "z", KeyS: "s", KeyD: "d", KeyE: "e" };

test("the layout is told by the keys printed in its places", () => {
  assert.equal(layoutOf(map(QWERTY)), null);
  assert.equal(layoutOf(map({ ...QWERTY, KeyQ: "a", KeyW: "z" })), "azerty");
  assert.equal(layoutOf(map({ ...QWERTY, KeyY: "z", KeyZ: "y" })), "qwertz");
  assert.equal(layoutOf(map({ ...QWERTY, KeyS: "o", KeyD: "e" })), "dvorak");
  assert.equal(layoutOf(map({ ...QWERTY, KeyS: "r", KeyE: "f" })), "colemak");
});

test("a browser that cannot tell the layout gives none", async () => {
  assert.equal(await detectLayout({}), null);
  assert.equal(await detectLayout(undefined), null);
});

test("the layout comes from the browser's layout map", async () => {
  const keyboard = { getLayoutMap: async () => map({ ...QWERTY, KeyQ: "a", KeyW: "z" }) };
  assert.equal(await detectLayout({ keyboard }), "azerty");
});

test("a browser that does not answer, or refuses, gives none", async () => {
  const hangs = { getLayoutMap: () => new Promise(() => {}) };
  assert.equal(await detectLayout({ keyboard: hangs }, 5), null);
  const refuses = { getLayoutMap: async () => Promise.reject(new Error("policy")) };
  assert.equal(await detectLayout({ keyboard: refuses }), null);
});
