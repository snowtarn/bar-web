import assert from "node:assert/strict";
import { test } from "node:test";
import { noTree, shot, tree } from "../testing/format7-game.ts";
import { NewWrites } from "./new-writes.ts";

test("what a chunk's first frame repeats is no new write", () => {
  const writes = new NewWrites();
  assert.deepEqual(writes.of([tree(1, 20), tree(2, 30)]), [tree(1, 20), tree(2, 30)]);
  assert.deepEqual(writes.of([tree(1, 20), tree(3, 40)]), [tree(3, 40)]);
  assert.deepEqual(writes.of([noTree(1)]), [noTree(1)]);
  assert.deepEqual(writes.of([noTree(1), tree(2, 30)]), []);
});

test("the same place written in another frame is a new write", () => {
  const writes = new NewWrites();
  writes.of([shot(4, 100, 50)]);
  assert.deepEqual(writes.of([shot(4, 101, 50)]), [shot(4, 101, 50)]);
});
