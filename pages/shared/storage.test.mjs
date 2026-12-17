import assert from "node:assert/strict";
import { test } from "node:test";
import { browserStorage, storageRefused } from "./storage.mjs";

// A storage that keeps what it is given, or one that refuses every write.
const keeping = () => {
  const items = new Map();
  return {
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
    items,
  };
};
const refusing = {
  setItem() {
    throw new Error("QuotaExceededError");
  },
  removeItem() {},
};

test("a browser whose localStorage throws on access gives no storage", () => {
  const env = {};
  Object.defineProperty(env, "localStorage", {
    get() {
      throw new Error("SecurityError");
    },
  });
  assert.equal(browserStorage(env), null);
  const storage = keeping();
  assert.equal(browserStorage({ localStorage: storage }), storage);
});

test("storage is refused when there is none or it refuses a write, and the probe leaves nothing", () => {
  const storage = keeping();
  assert.equal(storageRefused(storage), false);
  assert.equal(storage.items.size, 0);
  assert.equal(storageRefused(refusing), true);
  assert.equal(storageRefused(null), true);
});
