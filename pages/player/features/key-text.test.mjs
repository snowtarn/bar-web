import assert from "node:assert/strict";
import { test } from "node:test";
import { keyText, textLine } from "./key-text.mjs";

test("a key types its character, also with Shift or AltGr; not with Ctrl or Meta", () => {
  assert.equal(keyText({ key: "a" }), "a");
  assert.equal(keyText({ key: "A", shiftKey: true }), "A");
  assert.equal(keyText({ key: " " }), " ");
  assert.equal(keyText({ key: "@", ctrlKey: true, altKey: true }), "@");
  assert.equal(keyText({ key: "€" }), "€");
  assert.equal(keyText({ key: "a", ctrlKey: true }), null);
  assert.equal(keyText({ key: "v", metaKey: true }), null);
});

test("keys that type nothing: none", () => {
  for (const key of ["Enter", "Backspace", "ArrowLeft", "Shift", "Dead", ""])
    assert.equal(keyText({ key }), null, key);
});

test("the line carries the text's UTF-8 as hex", () => {
  assert.equal(textLine("h"), "text 68");
  assert.equal(textLine(" "), "text 20");
  assert.equal(textLine("é"), "text c3a9");
  assert.equal(textLine("😀"), "text f09f9880");
});
