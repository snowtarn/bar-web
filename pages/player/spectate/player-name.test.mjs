import assert from "node:assert/strict";
import { test } from "node:test";
import { keepName, keptName } from "./player-name.mjs";

function storageOf(items = {}) {
  const kept = new Map(Object.entries(items));
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
}

test("a name kept is the name next time; none, or one the rules refuse, is none", () => {
  const storage = storageOf();
  assert.equal(keptName(storage), null);
  keepName(storage, "Jo");
  assert.equal(keptName(storage), "Jo");
  assert.equal(keptName(storageOf({ "bar-online.link-name": "a;b" })), null);
});

test("a name kept with spaces comes back with _ for each space", () => {
  assert.equal(keptName(storageOf({ "bar-online.link-name": "Desktop is me" })), "Desktop_is_me");
});

test("a browser that refuses its storage keeps nothing and fails nothing", () => {
  const refusing = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  keepName(refusing, "Jo");
  assert.equal(keptName(refusing), null);
});
