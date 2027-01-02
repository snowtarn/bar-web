import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { remember, stored } from "../shared/settings-store.mjs";
import { reloadOrWait, startedByReload } from "./reload.mjs";

function page() {
  const kept = memoryStorage();
  const tab = memoryStorage();
  const it = { reloads: 0, tab };
  it.ask = (minutes) =>
    reloadOrWait({
      remember: (key, value) => remember(key, value, kept),
      stored: (key) => stored(key, kept),
      tab,
      now: 1e12 + minutes * 60_000,
      reload: () => it.reloads++,
    });
  return it;
}

test("the page reloads once an hour at most", () => {
  const it = page();
  it.ask(0);
  assert.equal(it.reloads, 1);
  assert.equal(it.ask(45), 900);
  assert.equal(it.reloads, 1);
  it.ask(61);
  assert.equal(it.reloads, 2);
});

test("only the load after such a reload goes on by itself", () => {
  const it = page();
  assert.equal(startedByReload(it), false);
  it.ask(0);
  assert.equal(startedByReload(it), true);
  assert.equal(startedByReload(it), false);
});
