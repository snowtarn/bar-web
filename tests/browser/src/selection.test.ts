import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Drag,
  dragsAround,
  measuredAgain,
  missedIn,
  phaseOf,
  type Sample,
  type SelectionRun,
  type Spot,
  selectionProblems,
} from "./selection.ts";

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

test("a game that ran faster to catch up is held to game speed", () => {
  assert.deepEqual(selectionProblems([run(10, 37, 27)]), []);
});

// Measures the runs in turn; returns the one that counts.
const measureInTurn = (...runs: SelectionRun[]) =>
  measuredAgain(async () => runs.shift() as SelectionRun);

test("a rate that dropped once is measured again", async () => {
  const counted = await measureInTurn(run(200, 30, 14), run(200, 30, 29));
  assert.equal(counted.tries, 2);
  assert.deepEqual(selectionProblems([counted]), []);
});

test("a rate that drops every time is a problem", async () => {
  const slow = run(200, 30, 14);
  const counted = await measureInTurn(slow, slow, slow, run(200, 30, 30));
  assert.equal(counted.tries, 3);
  assert.equal(selectionProblems([counted]).length, 1);
});

test("a phase carries the files the page read without the engine", () => {
  const phase = phaseOf("during", steady(30, 5), [], { files: 3, bytes: 1200 });
  assert.deepEqual(phase.pageReads, { files: 3, bytes: 1200 });
  assert.deepEqual(phaseOf("before", steady(30, 5)).pageReads, { files: 0, bytes: 0 });
});

const at = (id: number, x: number, y: number): Spot => ({ id, x, y });

const boxRun = (expected: number, missed: Spot[]): SelectionRun => ({
  ...run(expected - missed.length, 30, 30),
  box: { expected, missed },
});

test("a box that selects every unit it was drawn around has no problem", () => {
  assert.deepEqual(selectionProblems([boxRun(36, [])]), []);
});

test("a box that leaves units out is a problem", () => {
  assert.deepEqual(selectionProblems([boxRun(36, [at(7, 10, 20), at(9, 30.4, 40)])]), [
    "a box around 36 units did not select 2 of them (7 at 10, 20; 9 at 30, 40)",
  ]);
});

test("a box that left units out is not tried again", async () => {
  const counted = await measureInTurn(boxRun(36, [at(7, 10, 20)]), boxRun(36, []));
  assert.equal(selectionProblems([counted]).length, 1);
});

test("a box with no unit to take is a problem", () => {
  assert.deepEqual(selectionProblems([boxRun(0, [])]), ["no unit on screen to drag a box around"]);
});

test("a box is drawn around the units, from any of its corners", () => {
  const spots = [
    { id: 1, x: 100, y: 200 },
    { id: 2, x: 300, y: 150 },
  ];
  const drags = dragsAround(spots, 10);
  assert.deepEqual(drags[0], [
    [90, 140],
    [310, 210],
  ]);
  assert.deepEqual(
    drags.map(([from]) => from),
    [
      [90, 140],
      [310, 210],
      [310, 140],
      [90, 210],
    ],
  );
});

test("a unit still in the box that is not selected is missed, one that drove out is not", () => {
  const wanted = [at(1, 50, 50), at(2, 60, 60), at(3, 90, 90)];
  const now = [at(1, 50, 50), at(2, 60, 60), at(3, 120, 90), at(4, 70, 70)];
  const box: Drag = [
    [100, 100],
    [0, 0],
  ];
  assert.deepEqual(missedIn(box, wanted, now, [1]), [at(2, 60, 60)]);
});
