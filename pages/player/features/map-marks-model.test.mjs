import assert from "node:assert/strict";
import { test } from "node:test";
import { aliveMarks, LIFE_FRAMES, markShape } from "./map-marks-model.mjs";

const mark = (frame, x = 10) => ({ n: 1, x, z: 20, frame, color: [0, 1, 0] });

test("new marks are added to the kept ones", () => {
  const marks = aliveMarks([mark(100, 1)], { marks: [mark(110, 2)] }, 120);
  assert.deepEqual(
    marks.map((m) => m.x),
    [1, 2],
  );
});

test("a mark is dropped after its life", () => {
  const marks = aliveMarks([mark(100)], { marks: [] }, 100 + LIFE_FRAMES);
  assert.deepEqual(marks, []);
});

test("an answer without a list adds nothing", () => {
  assert.equal(aliveMarks([mark(100)], { marks: {} }, 101).length, 1);
  assert.equal(aliveMarks([], null, 101).length, 0);
});

test("a mark's ring is in its colour and fades with its age", () => {
  const fresh = markShape(mark(100), 100);
  const old = markShape(mark(100), 100 + LIFE_FRAMES / 2);
  assert.deepEqual([fresh.x, fresh.z], [10, 20]);
  assert.deepEqual(fresh.outline.slice(0, 3), [0, 1, 0]);
  assert.ok(old.outline[3] < fresh.outline[3]);
  assert.ok(old.fill[3] < fresh.fill[3]);
});
