import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { closeIntro, introClosed, rememberClosed } from "./intro.mjs";

// A page with the intro and its close button.
function page() {
  const classes = new Set();
  const intro = { classList: { add: (c) => classes.add(c) } };
  const close = { hidden: false };
  const elements = { intro, "intro-close": close };
  return { classes, close, doc: { getElementById: (id) => elements[id] ?? null } };
}

test("the intro stays closed in a browser that closed it once", () => {
  const kept = memoryStorage();
  assert.equal(introClosed(kept), false);
  rememberClosed(kept);
  assert.equal(introClosed(kept), true);
});

test("a browser that refuses site data shows the intro, and closing it throws nothing", () => {
  const refusing = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("SecurityError");
    },
  };
  for (const refused of [null, refusing]) {
    assert.equal(introClosed(refused), false);
    assert.doesNotThrow(() => rememberClosed(refused));
  }
});

test("closing the intro hides it and its close button", () => {
  const { classes, close, doc } = page();
  closeIntro(doc);
  assert.ok(classes.has("closed"));
  assert.equal(close.hidden, true);
});
