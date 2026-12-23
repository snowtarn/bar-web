import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aliveMarks,
  DRAWN_FRAMES,
  markShape,
  RING_FRAMES,
  ringedMarks,
  seenMarks,
} from "./map-marks-model.mjs";

const mark = (frame, x = 10) => ({
  n: 1,
  type: "point",
  x,
  z: 20,
  frame,
  color: [0, 1, 0],
  allyTeam: 0,
});

test("new marks are added to the kept ones", () => {
  const marks = aliveMarks([mark(100, 1)], { marks: [mark(110, 2)] }, 120);
  assert.deepEqual(
    marks.map((m) => m.x),
    [1, 2],
  );
});

test("a mark is dropped after its life", () => {
  const marks = aliveMarks([mark(100)], { marks: [] }, 100 + DRAWN_FRAMES);
  assert.deepEqual(marks, []);
});

test("an answer without a list adds nothing", () => {
  assert.equal(aliveMarks([mark(100)], { marks: {} }, 101).length, 1);
  assert.equal(aliveMarks([], null, 101).length, 0);
});

test("a mark's ring is in its colour and fades with its age", () => {
  const fresh = markShape(mark(100), 100);
  const old = markShape(mark(100), 100 + RING_FRAMES / 2);
  assert.deepEqual([fresh.x, fresh.z], [10, 20]);
  assert.deepEqual(fresh.outline.slice(0, 3), [0, 1, 0]);
  assert.ok(old.outline[3] < fresh.outline[3]);
  assert.ok(old.fill[3] < fresh.fill[3]);
});

test("a mark's ring goes long before the mark, and a line has none", () => {
  const line = { ...mark(100), type: "line", x2: 30, z2: 40 };
  assert.equal(ringedMarks([mark(100), line], 101).length, 1);
  assert.equal(ringedMarks([mark(100)], 100 + RING_FRAMES).length, 0);
});

const spectators = ({ allyTeam: _, ...mark }) => mark;

test("an erasure takes the marks near it that came before", () => {
  const eraser = { ...mark(110, 50), type: "erase" };
  const marks = aliveMarks([mark(100, 1), mark(100, 900)], { marks: [eraser, mark(111, 2)] }, 120);
  assert.deepEqual(
    marks.map((m) => m.x),
    [900, 2],
  );
});

test("a spectator's erasure leaves the players' marks", () => {
  const eraser = spectators({ ...mark(110), type: "erase" });
  const marks = aliveMarks([mark(100), spectators(mark(100))], { marks: [eraser] }, 120);
  assert.deepEqual(marks, [mark(100)]);
});

test("a side's view has its own marks alone, the full view every one", () => {
  const all = [mark(1), { ...mark(1), allyTeam: 1 }, spectators(mark(1))];
  assert.equal(seenMarks(all, -1).length, 3);
  assert.deepEqual(seenMarks(all, 1), [all[1]]);
});
