import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { forgetVisitor, VISITOR_KEY, visitorId } from "./visitor.mjs";

const refusing = () => {
  throw new Error("storage refused");
};

test("the first call makes an id of 16 hex and keeps it", () => {
  const store = memoryStorage();
  const id = visitorId(() => store);
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(store.items.get(VISITOR_KEY), id);
});

test("later calls give the kept id", () => {
  const store = memoryStorage();
  assert.equal(
    visitorId(() => store),
    visitorId(() => store),
  );
});

test("a kept value that is not an id is replaced", () => {
  const store = memoryStorage();
  store.setItem(VISITOR_KEY, "not an id");
  assert.match(
    visitorId(() => store),
    /^[0-9a-f]{16}$/,
  );
  assert.notEqual(store.items.get(VISITOR_KEY), "not an id");
});

test("ids differ between devices", () => {
  assert.notEqual(
    visitorId(() => memoryStorage()),
    visitorId(() => memoryStorage()),
  );
});

test("no id where storage is refused or missing", () => {
  assert.equal(visitorId(refusing), null);
  assert.equal(
    visitorId(() => null),
    null,
  );
  assert.equal(
    visitorId(() => ({ getItem: () => null, setItem: refusing })),
    null,
  );
});

test("forgetting deletes the id and survives refused storage", () => {
  const store = memoryStorage();
  visitorId(() => store);
  forgetVisitor(() => store);
  assert.equal(store.items.has(VISITOR_KEY), false);
  forgetVisitor(refusing);
});
