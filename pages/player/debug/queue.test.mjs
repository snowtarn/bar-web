import assert from "node:assert/strict";
import { test } from "node:test";
import { BoundedQueue } from "./queue.mjs";

test("lines come out in the order they went in", () => {
  const queue = new BoundedQueue();
  for (const line of ["a", "b", "c"]) queue.push(line);
  assert.deepEqual(queue.take(100), ["a", "b", "c"]);
  assert.equal(queue.length, 0);
});

test("past the line limit the oldest are dropped and counted", () => {
  const queue = new BoundedQueue({ maxLines: 2 });
  for (const line of ["a", "b", "c", "d"]) queue.push(line);
  assert.deepEqual(queue.take(100), ["c", "d"]);
  assert.equal(queue.takeDropped(), 2);
  assert.equal(queue.takeDropped(), 0);
});

test("past the byte limit the oldest are dropped", () => {
  const queue = new BoundedQueue({ maxBytes: 5 });
  for (const line of ["aaa", "bbb", "c"]) queue.push(line);
  assert.deepEqual(queue.take(100), ["bbb", "c"]);
});

test("a take stops at the byte budget but always gives one line", () => {
  const queue = new BoundedQueue();
  for (const line of ["aaaa", "bbbb", "cccc"]) queue.push(line);
  assert.deepEqual(queue.take(9), ["aaaa", "bbbb"]);
  assert.deepEqual(queue.take(1), ["cccc"]);
});
