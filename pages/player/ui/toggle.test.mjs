import assert from "node:assert/strict";
import { test } from "node:test";
import { Toggle, UndoStack } from "./toggle.mjs";

test("a choice made twice goes back to the state from before the first", () => {
  const t = new Toggle();
  assert.deepEqual(t.choose("line 3", 1200), { undo: false });
  assert.equal(t.isActive("line 3"), true);
  assert.deepEqual(t.choose("line 3", 400), { undo: true, before: 1200 });
  assert.equal(t.isActive("line 3"), false);
});

test("another choice replaces the active one and remembers its own state", () => {
  const t = new Toggle();
  t.choose("a", 100);
  assert.deepEqual(t.choose("b", 500), { undo: false });
  assert.deepEqual(t.choose("b", 900), { undo: true, before: 500 });
});

test("a forgotten choice is chosen anew, not undone", () => {
  const t = new Toggle();
  t.choose("a", 100);
  t.forget();
  assert.deepEqual(t.choose("a", 700), { undo: false });
});

test("escape undoes the newest selection first, each once", () => {
  const done = [];
  const stack = new UndoStack();
  stack.push("view", () => done.push("view"));
  stack.push("unit", () => done.push("unit"));
  assert.equal(stack.undoLatest(), true);
  assert.equal(stack.undoLatest(), true);
  assert.equal(stack.undoLatest(), false);
  assert.deepEqual(done, ["unit", "view"]);
});

test("a selection undone by its own control leaves the escape stack", () => {
  const done = [];
  const stack = new UndoStack();
  stack.push("view", () => done.push("view"));
  stack.push("unit", () => done.push("unit"));
  stack.drop("unit");
  stack.undoLatest();
  assert.deepEqual(done, ["view"]);
});
