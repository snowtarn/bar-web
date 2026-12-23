import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage, refuseStorage } from "./fake-storage.mjs";
import {
  browserStorage,
  browserTabStorage,
  pageStorage,
  storageRefused,
  tabStorage,
} from "./storage.mjs";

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

test("the browser's storages are used where it gives them", () => {
  const env = { localStorage: memoryStorage(), sessionStorage: memoryStorage() };
  assert.equal(pageStorage(env), env.localStorage);
  assert.equal(tabStorage(env), env.sessionStorage);
});

test("where refused, what is written is kept for the page, each storage apart", (t) => {
  const env = refuseStorage(t, {});
  assert.equal(browserTabStorage(env), null);
  pageStorage(env).setItem("kept", 1);
  assert.equal(pageStorage(env).getItem("kept"), "1");
  assert.equal(tabStorage(env).getItem("kept"), null);
  pageStorage(env).removeItem("kept");
  assert.equal(pageStorage(env).getItem("kept"), null);
});
