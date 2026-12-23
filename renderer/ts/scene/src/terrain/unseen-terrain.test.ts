import assert from "node:assert/strict";
import { test } from "node:test";
import { UnseenTerrain } from "./unseen-terrain.ts";

const rect = (x1: number, z1: number, x2: number, z2: number) => ({ x1, z1, x2, z2 });
const everywhere = () => true;
const nowhere = () => false;
/** Sees the ground left of `edge` (elmos). */
const leftOf = (edge: number) => (x: number) => x < edge;

/** 17 by 9 vertices, 8 elmos apart: blocks of 8 by 8, the last ones cut by the map's edge. */
const terrain = () => new UnseenTerrain(17, 9, 8);

test("a change in sight is shown as it is", () => {
  assert.deepEqual(terrain().shown([rect(2, 1, 12, 5)], everywhere), [rect(2, 1, 12, 5)]);
});

test("a change out of sight waits until its place is seen, and is told once", () => {
  const t = terrain();
  assert.deepEqual(t.shown([rect(2, 1, 4, 5)], nowhere), []);
  assert.deepEqual(t.seen(nowhere), []);
  assert.deepEqual(t.seen(everywhere), [rect(0, 0, 7, 7)]);
  assert.deepEqual(t.seen(everywhere), []);
});

test("of a change partly in sight the blocks seen are shown and the others wait", () => {
  const t = terrain();
  assert.deepEqual(t.shown([rect(2, 1, 12, 5)], leftOf(64)), [rect(0, 0, 7, 7)]);
  assert.deepEqual(t.seen(everywhere), [rect(8, 0, 15, 7)]);
});

test("a block at the map's edge ends there", () => {
  const t = terrain();
  t.shown([rect(16, 8, 16, 8)], nowhere);
  assert.deepEqual(t.seen(everywhere), [rect(16, 8, 16, 8)]);
});

test("other heights for the whole map are shown everywhere, and nothing waits any more", () => {
  const t = terrain();
  t.shown([rect(2, 1, 4, 5)], nowhere);
  assert.deepEqual(t.shown([rect(0, 0, 16, 8)], nowhere), [rect(0, 0, 16, 8)]);
  assert.deepEqual(t.seen(everywhere), []);
});

test("where it is not known which places changed, all that is out of sight waits", () => {
  const t = terrain();
  const seen = [rect(0, 0, 7, 7), rect(0, 8, 7, 8)];
  assert.deepEqual(t.shown([rect(0, 0, 16, 8)], leftOf(64), true), seen);
  assert.equal(t.seen(everywhere).length, 4);
});
