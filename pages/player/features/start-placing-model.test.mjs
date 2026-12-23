import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boxRing,
  boxView,
  insideBox,
  OUTSIDE_HINT,
  outsideHint,
  ownBox,
  PANEL,
  Phase,
  panelWords,
  phaseOf,
  whereToPlace,
  withOutline,
} from "./start-placing-model.mjs";

const box = { allyTeam: 0, xmin: 0, zmin: 0, xmax: 400, zmax: 200 };
const answer = (fields) => ({
  boxes: [box, { allyTeam: 1, xmin: 600, zmin: 0, xmax: 1000, zmax: 200 }],
  starts: [],
  placing: true,
  ready: false,
  team: 0,
  allyTeam: 0,
  ...fields,
});

test("nothing is placed once the game runs", () => {
  assert.equal(phaseOf(answer({ placing: false })), null);
});

test("the phases go from choosing, to placed, to ready", () => {
  assert.equal(phaseOf(answer()), Phase.Choosing);
  assert.equal(phaseOf(answer({ starts: [{ team: 0, x: 10, z: 10 }] })), Phase.Placed);
  assert.equal(phaseOf(answer({ ready: true })), Phase.Ready);
});

test("in a start draft the player waits until it may place, and readies after", () => {
  assert.equal(phaseOf(answer({ draft: { canPlace: false, turn: "Ann" } })), Phase.Waiting);
  assert.equal(phaseOf(answer({ draft: { canPlace: true } })), Phase.Choosing);
  assert.equal(phaseOf(answer({ draft: { canPlace: false }, ready: true })), Phase.Ready);
});

test("while waiting the panel names whose turn it is, and Ready waits too", () => {
  assert.equal(
    panelWords(Phase.Waiting, false, "Ann").help,
    "Your team places in turns. Ann places before you.",
  );
  assert.match(panelWords(Phase.Waiting, false).help, /Waiting for your team to join/);
  assert.equal(PANEL[Phase.Waiting].enabled, false);
});

test("another team's start does not count as placed", () => {
  assert.equal(phaseOf(answer({ starts: [{ team: 1, x: 700, z: 10 }] })), Phase.Choosing);
});

test("the own box is the one of the player's ally team", () => {
  assert.equal(ownBox(answer()), box);
  assert.equal(ownBox(answer({ allyTeam: 1 }))?.xmin, 600);
  assert.equal(ownBox(answer({ boxes: [] })), undefined);
});

test("a click is inside a box a little away from its edge, and anywhere without a box", () => {
  assert.equal(insideBox(box, 200, 100), true);
  assert.equal(insideBox(box, 401, 100), false);
  assert.equal(insideBox(box, 0.5, 100), false);
  assert.equal(insideBox(undefined, 5000, 5000), true);
});

test("the view shows the middle of the box and half of its longer side", () => {
  assert.deepEqual(boxView(box), { x: 200, z: 100, half: 200 });
});

test("the ring goes round the box in steps, from the top left, clockwise", () => {
  const ring = boxRing(box, 100);
  assert.deepEqual(ring[0], [0, 0]);
  assert.deepEqual(ring[1], [100, 0]);
  assert.equal(ring.length, 4 + 2 + 4 + 2);
  assert.ok(ring.every(([x, z]) => x >= 0 && x <= 400 && z >= 0 && z <= 200));
});

test("each phase has words, and only Ready has no button to press", () => {
  for (const phase of Object.values(Phase)) assert.ok(PANEL[phase].title.length > 0);
  assert.equal(PANEL[Phase.Choosing].enabled, true);
  assert.equal(PANEL[Phase.Ready].enabled, false);
  assert.match(OUTSIDE_HINT, /outside your start box/);
});

test("Ready stands out once the commander is placed", () => {
  assert.equal(panelWords(Phase.Choosing, false).minor, true);
  assert.ok(!panelWords(Phase.Placed, false).minor);
});

// A triangle in the lower left half of a 1000 x 1000 map, as setup.mjs's fractions, for ally
// team 0; ally team 1 has a rectangle (four corners: the engine's box is enough).
const OUTLINES = [
  [
    [0, 0],
    [0.5, 0],
    [0, 0.5],
    [0, 0.25],
    [0, 0.1],
  ],
  [
    [0.6, 0],
    [1, 0],
    [1, 0.2],
    [0.6, 0.2],
  ],
];
const MAP = { width: 1000, height: 1000 };
const triangle = withOutline(
  { allyTeam: 0, xmin: 0, zmin: 0, xmax: 500, zmax: 500 },
  OUTLINES,
  MAP,
);

test("a polygon box takes its outline in elmos; a rectangle stays as the engine gave it", () => {
  assert.deepEqual(triangle.outline[1], [500, 0]);
  const rect = { allyTeam: 1, xmin: 600, zmin: 0, xmax: 1000, zmax: 200 };
  assert.equal(withOutline(rect, OUTLINES, MAP), rect);
  assert.equal(withOutline(rect, null, MAP), rect);
});

test("a box keeps the outline the game answered", () => {
  const answered = { ...box, outline: [[600, 0]] };
  assert.equal(withOutline(answered, OUTLINES, MAP), answered);
});

test("a click inside a polygon box's rectangle but outside the polygon is outside", () => {
  assert.equal(insideBox(triangle, 100, 100), true);
  assert.equal(insideBox(triangle, 400, 400), false);
});

test("the ring of a polygon box follows its corners", () => {
  const ring = boxRing(triangle, 10000);
  assert.deepEqual(ring.slice(0, 3), [
    [0, 0],
    [500, 0],
    [0, 500],
  ]);
});

test("a phone is told where to tap by the colour of the player's own box", () => {
  assert.equal(whereToPlace({ ...box, color: [0, 0.3, 1] }, true), "Tap in the blue box");
  assert.equal(whereToPlace({ ...box, color: [1, 0.06, 0.02] }, true), "Tap in the red box");
  assert.equal(whereToPlace({ ...box, color: [1, 1, 1] }, true), "Tap in your start box");
  assert.equal(whereToPlace(undefined, true), "Tap on the map");
  assert.equal(whereToPlace(box, false), "Click in your start box");
});

test("on a touch screen the panel says tap, elsewhere click", () => {
  assert.match(panelWords(Phase.Choosing, true).help, /^Tap inside your start box/);
  assert.match(panelWords(Phase.Placed, true).help, /^Tap to move/);
  assert.equal(panelWords(Phase.Choosing, false).help, PANEL[Phase.Choosing].help);
  assert.match(outsideHint(true), /Tap inside it/);
  assert.equal(outsideHint(false), OUTSIDE_HINT);
});
