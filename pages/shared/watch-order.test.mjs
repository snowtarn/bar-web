import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "./fake-storage.mjs";
import { keepOrder, markOpened, openedReplays, orderAfter } from "./watch-order.mjs";

const [A, B, C, D] = ["a", "b", "c", "d"].map((digit) => digit.repeat(32));
const entry = (id, enhanced = true) => ({
  id,
  enhanced,
  map: "Isidis",
  teams: [["Amy"], ["Bo"]],
  durationS: 600,
});
const ids = (entries) => entries.map((e) => e.id);

test("the list is kept from the opened replay on, without those that need the engine", () => {
  const storage = memoryStorage();
  keepOrder([entry(A), entry(B), entry(C, false), entry(D)], B, storage);
  assert.deepEqual(orderAfter(B, storage), [{ id: D, map: "Isidis", size: "1v1", durationS: 600 }]);
  assert.deepEqual(ids(orderAfter(D, storage)), []);
  assert.deepEqual(ids(orderAfter(A, storage)), []);
});

test("the opened replays are kept once each", () => {
  const storage = memoryStorage();
  for (const id of [A, B, A]) markOpened(id, storage);
  assert.deepEqual([...openedReplays(storage)], [A, B]);
});

test("storage with anything else in it is as good as empty", () => {
  const storage = memoryStorage();
  storage.setItem("bar-web.watch-order", '{"a":1}');
  storage.setItem("bar-web.opened", "not json");
  assert.deepEqual(orderAfter(A, storage), []);
  assert.equal(openedReplays(storage).size, 0);
});
