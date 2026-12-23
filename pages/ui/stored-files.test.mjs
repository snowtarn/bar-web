import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { IN_USE, mountStoredFiles, question } from "./stored-files.mjs";

const GB = 1e9;

// A minimal document: elements keep their properties and children.
class FakeElement extends EventTarget {
  children = [];
  type = "";
  className = "";
  textContent = "";
  hidden = false;
  setAttribute() {}
  focus() {}
  append(...children) {
    this.children.push(...children);
  }
  replaceChildren(...children) {
    this.children = children;
  }
}

beforeEach(() => {
  globalThis.document = { createElement: () => new FakeElement() };
});
afterEach(() => {
  delete globalThis.document;
});

const all = (node) => [node, ...node.children.flatMap(all)];
const texts = (node) =>
  all(node)
    .map((e) => e.textContent)
    .filter(Boolean);
const settle = () => new Promise((resolve) => setTimeout(resolve));

// The opened panel over a store of `size` bytes, of which clearing leaves `left`.
async function opened({ size, left = 0 }) {
  const store = {
    cleared: 0,
    storedBytes: async () => (store.cleared > 0 ? left : size),
    clearStored: async () => store.cleared++,
  };
  const panel = new FakeElement();
  const { refresh } = mountStoredFiles(panel, async () => store);
  await refresh();
  const press = async (label) => {
    all(panel)
      .find((e) => e.textContent === label)
      .dispatchEvent(new Event("click"));
    await settle();
  };
  return { panel, store, press, refresh };
}

test("the size is shown with a button", async () => {
  const { panel } = await opened({ size: 1.2 * GB });
  assert.deepEqual(texts(panel), ["Stored game files", "1.2 GB", "Clear"]);
});

test("without stored files there is nothing to clear", async () => {
  const { panel } = await opened({ size: 0 });
  assert.deepEqual(texts(panel), ["Stored game files", "None"]);
});

test("nothing is deleted before the question is answered", async () => {
  const { panel, store, press } = await opened({ size: 1.2 * GB });
  await press("Clear");
  assert.deepEqual(texts(panel), [question(1.2 * GB), "Delete", "Cancel"]);
  await press("Cancel");
  assert.deepEqual(texts(panel), ["Stored game files", "1.2 GB", "Clear"]);
  assert.equal(store.cleared, 0);
});

test("yes deletes, and the new size is shown", async () => {
  const { panel, store, press } = await opened({ size: GB });
  await press("Clear");
  await press("Delete");
  assert.equal(store.cleared, 1);
  assert.deepEqual(texts(panel), ["Stored game files", "None"]);
});

test("what an open game keeps is said", async () => {
  const { panel, press } = await opened({ size: GB, left: 0.3 * GB });
  await press("Clear");
  await press("Delete");
  assert.deepEqual(texts(panel), ["Stored game files", "300 MB", "Clear", IN_USE]);
});

test("the panel opened again shows the size, not the old question", async () => {
  const { panel, press, refresh } = await opened({ size: GB });
  await press("Clear");
  await refresh();
  assert.deepEqual(texts(panel), ["Stored game files", "1.0 GB", "Clear"]);
});

test("a browser that refuses the storage shows nothing of it", async () => {
  const panel = new FakeElement();
  const refused = { storedBytes: () => Promise.reject(new DOMException("no", "SecurityError")) };
  await mountStoredFiles(panel, async () => refused).refresh();
  assert.equal(panel.children[0].hidden, true);
});
