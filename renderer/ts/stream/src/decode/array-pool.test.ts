import assert from "node:assert/strict";
import { test } from "node:test";
import { Predictor } from "../format/predictor.ts";
import { ArrayPool } from "./array-pool.ts";
import { FrameArena } from "./frame-arena.ts";

test("a given array comes back zeroed, one of another size or type does not", () => {
  const pool = new ArrayPool();
  const a = pool.take(Int32Array, 8);
  a.fill(7);
  pool.give(a);
  assert.equal(pool.take(Uint32Array, 8) === (a as unknown), false);
  const again = pool.take(Int32Array, 8);
  assert.equal(again, a);
  assert.deepEqual(Array.from(again), new Array(8).fill(0));
  assert.equal(pool.made, 2);
});

test("a pool keeps a bounded amount and an unpooled one nothing", () => {
  const pool = new ArrayPool(100);
  pool.give(new Uint8Array(60));
  pool.give(new Uint8Array(60));
  assert.equal(pool.pooledBytes, 60);
  const none = new ArrayPool(0);
  none.give(new Uint8Array(1));
  assert.equal(none.pooledBytes, 0);
});

test("a predictor released to a pool lends its arrays to the next, and the values are alone", () => {
  const pool = new ArrayPool();
  const first = new Predictor(2, 4, pool);
  first.hold(3, 1, 99);
  first.markKnown(3);
  first.release();
  const made = pool.made;
  const second = new Predictor(2, 4, pool);
  second.hold(3, 0, 5);
  assert.equal(pool.made, made, "no array made for the second");
  assert.equal(second.value(3, 1), 0);
  assert.equal(second.isKnown(3), false);
});

test("growing a predictor gives the smaller arrays back for the next to take", () => {
  const pool = new ArrayPool();
  const p = new Predictor(1, 4, pool);
  p.hold(100, 0, 1); // 4 -> 128 entities in one doubling run
  const made = pool.made;
  const q = new Predictor(1, 4, pool);
  q.hold(3, 0, 1);
  assert.ok(pool.made <= made + 3, "the first size was a reuse");
});

test("an arena's arrays are zeroed and independent within a frame, reused by the next", () => {
  const arena = new FrameArena();
  const a = arena.take(4);
  a.fill(9);
  const b = arena.take(4);
  assert.deepEqual(Array.from(b), [0, 0, 0, 0]);
  assert.deepEqual(Array.from(a), [9, 9, 9, 9]);
  arena.reset();
  assert.deepEqual(Array.from(arena.take(4)), [0, 0, 0, 0]);
  assert.equal(a.buffer, arena.take(1).buffer);
});

test("a frame larger than the arena keeps its earlier arrays", () => {
  const arena = new FrameArena();
  const a = arena.take(10);
  a.fill(5);
  const big = arena.take(1 << 20);
  assert.equal(big.length, 1 << 20);
  assert.deepEqual(Array.from(a), new Array(10).fill(5));
});
