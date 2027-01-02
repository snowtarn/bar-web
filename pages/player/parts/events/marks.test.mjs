import assert from "node:assert/strict";
import { test } from "node:test";
import { eventMarks, timelineOf } from "./marks.mjs";

const unit = (commander = false) => ({ shown: "Unit", commander });
const item = (kind, fields) => ({ kind, frame: 900, team: 0, place: { x: 1, z: 2 }, ...fields });
const marksOf = (lists) =>
  eventMarks({ losses: [], given: [], flown: [], highlights: [], ...lists });

test("only a very dear loss is marked, and a commander's has its own marker", () => {
  const loss = (metal, commander) => item("lost", { metal, unit: unit(commander) });
  const [mark, ...more] = marksOf({ losses: [loss(600), loss(9000), loss(9000, true)] });
  assert.deepEqual(more, []);
  assert.deepEqual([mark.kind, mark.what, mark.place], ["dear-loss", "Unit", { x: 1, z: 2 }]);
});

test("a commander's flight is marked, another unit's is not", () => {
  const flown = [true, false].map((commander) => item("flown", { unit: unit(commander) }));
  assert.equal(marksOf({ flown }).length, 1);
});

test("what a player who goes out leaves behind is no gift", () => {
  const given = [item("given", { metal: 9000, units: 50 })];
  const out = (frame) => [item("out", { frame, place: null })];
  assert.equal(marksOf({ given, highlights: out(900) }).length, 0);
  assert.equal(marksOf({ given, highlights: out(9000) }).length, 1);
});

test("at most ten of a kind are marked, the dearest", () => {
  const losses = Array.from({ length: 30 }, (_, i) =>
    item("lost", { metal: 9000 + i, frame: i, unit: unit() }),
  );
  const frames = marksOf({ losses }).map((m) => m.frame);
  assert.equal(frames.length, 10);
  assert.equal(Math.min(...frames), 20);
});

test("a mark on the timeline says what it is about, at its place", () => {
  const mark = { kind: "dear-loss", frame: 900, team: 2, what: "Titan", place: { x: 1, z: 2 } };
  const { groups, events } = timelineOf([mark], (frame) => frame / 30);
  assert.deepEqual(
    groups.map((g) => g.label),
    ["Expensive loss"],
  );
  assert.partialDeepStrictEqual(events[0], {
    ...{ group: "dear-loss", seconds: 30, player: 2, x: 1, z: 2 },
    label: "Expensive loss, Titan",
  });
});
