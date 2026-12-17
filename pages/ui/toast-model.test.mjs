import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { INFO_MS, MAX_SHOWN, ToastList, WARNING_MS } from "./toast-model.mjs";

const texts = (list) => list.shown.map((t) => t.text);

// A list on its own storage, with `specs` shown at time 0.
function listWith(specs, storage = memoryStorage()) {
  const list = new ToastList(storage);
  for (const spec of specs) list.show(spec, 0);
  return list;
}

test("information goes by itself after a few seconds", () => {
  const list = listWith([{ kind: "info", text: "Link copied" }]);
  list.expire(INFO_MS - 1);
  assert.deepEqual(texts(list), ["Link copied"]);
  list.expire(INFO_MS);
  assert.deepEqual(texts(list), []);
});

test("a warning stays longer, and goes at a tap", () => {
  const list = listWith([{ kind: "warning", text: "Drawing with WebGL2" }]);
  list.expire(INFO_MS);
  assert.deepEqual(texts(list), ["Drawing with WebGL2"]);
  list.expire(WARNING_MS);
  assert.deepEqual(texts(list), []);
  const tapped = listWith([{ kind: "warning", text: "w" }]);
  assert.equal(tapped.dismiss(tapped.shown[0].id), true);
  assert.deepEqual(texts(tapped), []);
});

test("an error stays until dismissed, and can be dismissed", () => {
  const list = listWith([{ kind: "error", text: "The device was lost" }]);
  list.expire(10 * 60_000);
  assert.deepEqual(texts(list), ["The device was lost"]);
  assert.equal(list.nextExpiry(), Number.POSITIVE_INFINITY);
  list.dismiss(list.shown[0].id);
  assert.deepEqual(texts(list), []);
});

test("a toast shown once per device is not shown again after it was acknowledged", () => {
  const storage = memoryStorage();
  const spec = { kind: "warning", text: "Drawing with WebGL2", once: "fallback" };
  const first = listWith([spec], storage);
  first.expire(WARNING_MS); // gone by itself: seen
  const nextLoad = new ToastList(storage);
  assert.equal(nextLoad.show(spec, 0), null);
  assert.deepEqual(texts(nextLoad), []);
});

test("a once toast is shown again on the next load if it was never acknowledged", () => {
  const storage = memoryStorage();
  const spec = { kind: "warning", text: "Drawing with WebGL2", once: "fallback" };
  listWith([spec], storage); // the page closed while it showed
  assert.notEqual(new ToastList(storage).show(spec, 0), null);
});

test("the same text while it shows is not repeated: its time starts again", () => {
  const list = listWith([{ text: "x" }]);
  list.show({ text: "x" }, 3000);
  assert.deepEqual(texts(list), ["x"]);
  list.expire(INFO_MS);
  assert.deepEqual(texts(list), ["x"]);
});

test("several stack, at most a few: the oldest that is not an error goes first", () => {
  const specs = [{ kind: "error", text: "e" }, { text: "a" }, { text: "b" }, { text: "c" }];
  const list = listWith(specs);
  assert.equal(list.shown.length, MAX_SHOWN);
  assert.deepEqual(texts(list), ["e", "b", "c"]);
});

test("an unknown kind is a mistake", () => {
  assert.throws(() => new ToastList(memoryStorage()).show({ kind: "fatal", text: "x" }, 0));
});
