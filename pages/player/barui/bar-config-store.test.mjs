import assert from "node:assert/strict";
import { test } from "node:test";
import { keepConfigKey, storedBarConfig } from "./bar-config-store.mjs";

function memory(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
}

test("one key is kept beside what was kept before", () => {
  const storage = memory();
  keepConfigKey("a", "1", storage);
  keepConfigKey("b", "2", storage);
  assert.deepEqual(storedBarConfig(storage), { config: { a: "1", b: "2" }, widgetData: null });
});
