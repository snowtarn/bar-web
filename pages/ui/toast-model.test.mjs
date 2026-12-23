import assert from "node:assert/strict";
import { test } from "node:test";
import { INFO_MS, MAX_SHOWN, ToastList, WARNING_MS } from "./toast-model.mjs";

const texts = (list) => list.shown.map((t) => t.text);

// A list with `specs` shown at time 0.
function listWith(specs) {
  const list = new ToastList();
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
  const list = listWith([{ kind: "warning", text: "The storage is full" }]);
  list.expire(INFO_MS);
  assert.deepEqual(texts(list), ["The storage is full"]);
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
  assert.throws(() => new ToastList().show({ kind: "fatal", text: "x" }, 0));
});
