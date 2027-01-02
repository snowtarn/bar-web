import assert from "node:assert/strict";
import { test } from "node:test";
import { eventText, markers } from "./model.mjs";
import { OwnMarks } from "./own-marks.mjs";

const GROUPS = [
  { id: "a", label: "Attacks", icon: "flag", colour: null },
  { id: "b", label: "Builds", icon: null, colour: "#00ff00" },
];
const event = (id, group, frame, more = {}) => ({ id, group, frame, label: id, ...more });

function marksWith(events, options) {
  const marks = new OwnMarks(options);
  marks.set({ groups: GROUPS, events });
  return marks;
}

const ids = (marks) => marks.shown.map((m) => m.id);

test("a group switched off stays off when new marks come", () => {
  const marks = marksWith([event("one", "a", 1), event("two", "b", 2)]);
  marks.toggle({ id: "a" });
  assert.deepEqual(ids(marks), ["two"]);
  marks.set({ groups: GROUPS, events: [event("three", "a", 3)] });
  assert.deepEqual(ids(marks), []);
  marks.toggle({ id: "a" });
  assert.deepEqual(ids(marks), ["three"]);
});

test("each owner has marks and groups of its own", () => {
  const marks = marksWith([event("one", "a", 1)]);
  marks.set({ groups: GROUPS, events: [event("two", "a", 2)] }, "part");
  assert.deepEqual(ids(marks), ["one", "two"]);
  marks.toggle({ id: "a", owner: "part" });
  assert.deepEqual(ids(marks), ["one"]);
  marks.set({ groups: [], events: [] });
  assert.deepEqual(
    marks.groups.map((g) => g.owner),
    ["part", "part"],
  );
});

test("an event of a group that is not there is left out", () => {
  assert.deepEqual(ids(marksWith([event("one", "none", 1)])), []);
});

test("every change is told", () => {
  let changes = 0;
  const marks = marksWith([], { onChange: () => changes++ });
  marks.toggle({ id: "a" });
  assert.equal(changes, 2);
});

test("marks close together are named by their group, one alone by its own label", () => {
  const { shown } = marksWith([event("one", "a", 1), event("two", "a", 2), event("far", "a", 90)]);
  const drawn = markers({ frames: { first: 0, last: 100 }, events: shown }, { mergeWithin: 0.1 });
  assert.deepEqual(
    drawn.map((m) => m.label),
    ["Attacks ×2", "far"],
  );
});

test("a mark of nobody is told without a name", () => {
  const [mark] = marksWith([event("one", "b", 30)]).shown;
  assert.equal(eventText(mark, { clock: (frame) => `at ${frame}` }), "one · at 30");
});
