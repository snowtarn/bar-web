import assert from "node:assert/strict";
import { test } from "node:test";
import { PALETTE_FLOATS, PaletteStore } from "./palette-store.ts";

function runs(store: PaletteStore): [number, number][] {
  const out: [number, number][] = [];
  store.takeDirty((first, count) => out.push([first, count]));
  return out;
}

test("ranges are handed out one after the other", () => {
  const store = new PaletteStore(256);
  assert.deepEqual([store.allocate(3), store.allocate(5), store.used], [0, 3, 8]);
});

test("a freed range is reused by the next range of its size", () => {
  const store = new PaletteStore(256);
  const first = store.allocate(3);
  store.allocate(5);
  store.free(first, 3);
  assert.deepEqual([store.allocate(4), store.allocate(3)], [8, 0]);
});

test("the store grows, keeping what it holds", () => {
  const store = new PaletteStore(64);
  store.data[PALETTE_FLOATS] = 7;
  store.allocate(100);
  assert.equal(store.capacity, 128);
  assert.equal(store.grown, true);
  assert.equal(store.data[PALETTE_FLOATS], 7);
});

test("changed pieces are uploaded by pages, neighbouring pages in one run", () => {
  const store = new PaletteStore(1024);
  store.allocate(300);
  store.touch(10, 2);
  store.touch(70, 1);
  store.touch(250, 10);
  assert.deepEqual(runs(store), [
    [0, 128],
    [192, 108],
  ]);
  assert.deepEqual(runs(store), []);
});
