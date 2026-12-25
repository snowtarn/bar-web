import assert from "node:assert/strict";
import { test } from "node:test";
import { boundsOf, grownRect, TERRAIN_HISTORY, TerrainCopy, uploadsOf } from "./terrain-copy.ts";

const rect = (x1: number, z1: number, x2: number, z2: number) => ({ x1, z1, x2, z2 });

test("a consumer gets the changes after the revision it saw, oldest first", () => {
  const copy = new TerrainCopy(new Float32Array(4), 2, 2);
  copy.changed(rect(0, 0, 0, 0));
  copy.changed(rect(1, 1, 1, 1));
  assert.deepEqual(copy.since(0), [rect(0, 0, 0, 0), rect(1, 1, 1, 1)]);
  assert.deepEqual(copy.since(1), [rect(1, 1, 1, 1)]);
  assert.deepEqual(copy.since(2), []);
});

test("a consumer further behind than the history gets null: everything changed", () => {
  const copy = new TerrainCopy(new Float32Array(4), 2, 2);
  for (let i = 0; i <= TERRAIN_HISTORY; i++) copy.changed(rect(0, 0, 0, 0));
  assert.equal(copy.since(0), null);
  assert.equal(copy.since(1)?.length, TERRAIN_HISTORY);
});

test("a rectangle grows within the map", () => {
  assert.deepEqual(grownRect(rect(0, 3, 5, 9), 1, 6, 10), rect(0, 2, 5, 9));
});

test("the bounds of rectangles hold them all", () => {
  assert.deepEqual(boundsOf([rect(2, 3, 4, 5), rect(0, 4, 3, 9)]), rect(0, 3, 4, 9));
});

test("changes that fill half the ground around them are uploaded as one", () => {
  const halves = [rect(0, 0, 9, 4), rect(0, 5, 9, 9)];
  assert.deepEqual(uploadsOf(halves), [rect(0, 0, 9, 9)]);
});

test("changes far apart, or none, are uploaded as they are", () => {
  const corners = [rect(0, 0, 1, 1), rect(60, 60, 61, 61)];
  assert.equal(uploadsOf(corners), corners);
  assert.deepEqual(uploadsOf([]), []);
});
