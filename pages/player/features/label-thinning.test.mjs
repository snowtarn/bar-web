import assert from "node:assert/strict";
import { test } from "node:test";
import { clearOf, overlaps, thinLabels } from "./label-thinning.mjs";

const label = (x, y, rank = 1) => ({ at: [x, y], width: 20, height: 10, rank });

test("boxes overlap when their centres are closer than their sizes", () => {
  assert.equal(overlaps(label(0, 0), label(19, 0)), true);
  assert.equal(overlaps(label(0, 0), label(21, 0)), false);
  assert.equal(overlaps(label(0, 0), label(21, 0), 2), true, "with a gap kept");
});

test("of labels that would cover one another, the highest ranked is shown", () => {
  assert.deepEqual(thinLabels([label(0, 0, 2.3), label(5, 2, 4.3), label(100, 0, 2.3)]), [
    false,
    true,
    true,
  ]);
});

test("at equal rank the first is kept", () => {
  assert.deepEqual(thinLabels([label(0, 0), label(5, 0)]), [true, false]);
});

test("a label not in the picture is not shown and keeps no room", () => {
  assert.deepEqual(thinLabels([{ ...label(0, 0, 9), at: null }, label(0, 0)]), [false, true]);
});

test("a label that covers no other stays where it is", () => {
  assert.deepEqual(clearOf(label(0, 0), [label(0, 11), label(30, 0)]), [0, 0]);
});

test("a label over another moves off it, the shorter way", () => {
  assert.deepEqual(clearOf(label(0, 3), [label(5, 0)], 2), [0, 12]);
  assert.deepEqual(clearOf(label(0, -3), [label(5, 0)], 2), [0, -12]);
});

test("a label does not move onto a third one", () => {
  assert.deepEqual(clearOf(label(0, 3), [label(0, 0), label(0, 15)]), [0, -10]);
});
