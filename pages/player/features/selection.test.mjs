import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boxStyle,
  engineChanged,
  picked,
  sameSelection,
  selectionAfter,
  teachFactories,
} from "./selection.mjs";

test("selections are the same only with the same units in the same order", () => {
  assert.ok(sameSelection([1, 2], [1, 2]));
  assert.equal(sameSelection([1, 2], [2, 1]), false);
  assert.equal(sameSelection([1], [1, 2]), false);
});

test("a pick replaces the selection; on the ground it clears it", () => {
  assert.deepEqual(selectionAfter([1, 2], [3]), [3]);
  assert.deepEqual(selectionAfter([1, 2], []), []);
});

test("Shift adds to the selection and Ctrl takes away from it", () => {
  assert.deepEqual(selectionAfter([1, 2], [2, 3], { shiftKey: true }), [1, 2, 3]);
  assert.deepEqual(selectionAfter([1, 2, 3], [2], { ctrlKey: true }), [1, 3]);
});

test("the box spans the two points whichever way it was dragged", () => {
  assert.deepEqual(boxStyle([30, 40], [10, 50]), {
    left: "10px",
    top: "40px",
    width: "20px",
    height: "10px",
  });
});

test("the engine's selection counts as changed only where it differs from the page's own units", () => {
  const own = (id) => id < 100;
  assert.equal(engineChanged([3, 7], [7, 3], own), false);
  assert.equal(engineChanged([], [150], own), false); // another team's unit, only looked at
  assert.equal(engineChanged([3], [3, 7], own), true);
  assert.equal(engineChanged([4], [], own), true);
});

test("the renderer is told which definitions are factories once the engine has said", async () => {
  const told = [];
  const units = new Map([
    [1, { id: 1 }],
    [2, { id: 2, factory: true }],
  ]);
  teachFactories({ setFactories: (ids) => told.push(ids) }, { units: Promise.resolve(units) });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(told, [[2]]);
});

// A viewer whose pick finds `under` at the points listed (CSS pixels, pixel ratio 1) and whose
// box finds `boxed`; units 1 and 2 are the player's, 9 is the enemy's.
function pickViewer({ under = {}, boxed = [] } = {}) {
  return {
    pixelRatio: 1,
    pick: (x, y) => under[`${x},${y}`] ?? -1,
    pickBox: () => boxed,
    units: { team: (id) => (id === 9 ? 1 : 0) },
  };
}

test("a click takes the unit under the pointer, of any team", () => {
  const viewer = pickViewer({ under: { "52,51": 9 } });
  assert.deepEqual(picked(viewer, [50, 50], [52, 51], 0), [9]);
});

test("a box takes the player's own units whose middle it holds", () => {
  const viewer = pickViewer({ boxed: [1, 9, 2] });
  assert.deepEqual(picked(viewer, [10, 10], [90, 90], 0), [1, 2]);
});

test("a short drag that boxes no middle takes the unit it started on", () => {
  const viewer = pickViewer({ under: { "50,50": 1 } });
  assert.deepEqual(picked(viewer, [50, 50], [58, 56], 0), [1]);
});

test("a short drag that boxes no middle and started on the ground takes the unit it ended on", () => {
  const viewer = pickViewer({ under: { "58,56": 2 } });
  assert.deepEqual(picked(viewer, [50, 50], [58, 56], 0), [2]);
});

test("a longer drag that boxes nothing takes nothing", () => {
  const viewer = pickViewer({ under: { "50,50": 1 } });
  assert.deepEqual(picked(viewer, [50, 50], [90, 90], 0), []);
});

test("a short drag takes only the player's own units", () => {
  const viewer = pickViewer({ under: { "50,50": 9 } });
  assert.deepEqual(picked(viewer, [50, 50], [58, 56], 0), []);
});
