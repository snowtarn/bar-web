import assert from "node:assert/strict";
import { test } from "node:test";
import { phaseOf, type Sample, type SelectionRun, selectionProblems } from "./selection.ts";

// Samples every 100 ms for `seconds`, the simulation at `perSecond` frames a second.
function steady(perSecond: number, seconds: number): Sample[] {
  return Array.from({ length: seconds * 10 + 1 }, (_, i) => ({
    at: i * 100,
    sim: (i * perSecond) / 10,
    drawn: i * 6,
  }));
}

const run = (selected: number, before: number, during: number): SelectionRun => ({
  kind: 1,
  selected,
  phases: [before, during].map((perSecond) => phaseOf("p", steady(perSecond, 5))),
});

test("a phase has the simulation's rate, the draw rate and the longest stall", () => {
  const phase = phaseOf("before", steady(30, 5));
  assert.equal(phase.simPerSecond, 30);
  assert.equal(phase.drawnPerSecond, 60);
  assert.equal(phase.longestStallMs, 0);
});

test("a stretch where the simulation stood still is a stall", () => {
  const samples = steady(30, 5).map((s) => (s.at >= 2000 && s.at < 3000 ? { ...s, sim: 60 } : s));
  assert.ok(phaseOf("during", samples).longestStallMs >= 900);
});

test("a selection that keeps the rate has no problem", () => {
  assert.deepEqual(selectionProblems([run(200, 30, 29)]), []);
});

test("a selection that lowers the rate by more than a fifth is a problem", () => {
  const [problem] = selectionProblems([run(200, 30, 14)]);
  assert.match(problem as string, /selecting 200 units lowered the simulation from 30 to 14/);
});

test("a phase carries the files the page read without the engine", () => {
  const phase = phaseOf("during", steady(30, 5), [], { files: 3, bytes: 1200 });
  assert.deepEqual(phase.pageReads, { files: 3, bytes: 1200 });
  assert.deepEqual(phaseOf("before", steady(30, 5)).pageReads, { files: 0, bytes: 0 });
});
