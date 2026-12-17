import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inside,
  layerRatio,
  legibleColour,
  minimapPoint,
  nameAlpha,
  project,
  shownPlayers,
} from "./look.mjs";

// Players of two ally teams and a spectator (neutral names).
const teams = [
  { id: 0, allyTeam: 0 },
  { id: 1, allyTeam: 0 },
  { id: 2, allyTeam: 1 },
];
const players = [
  { id: 0, team: 0, spectator: false, name: "Alder" },
  { id: 1, team: 1, spectator: false, name: "Birch" },
  { id: 2, team: 2, spectator: false, name: "Cedar" },
  { id: 3, team: 0, spectator: true, name: "Dune" },
];

const shownIds = (view) =>
  [...shownPlayers(players, teams, view).entries()].filter(([, v]) => v).map(([id]) => id);

test("with every view on, every player's cursor shows; a spectator's never", () => {
  assert.deepEqual(shownIds(-1), [0, 1, 2]);
});

test("with a team's view on, only that ally team's cursors show", () => {
  assert.deepEqual(shownIds(0), [0, 1]);
  assert.deepEqual(shownIds(1), [2]);
});

test("names fade out between 4000 and 6500 elmos of camera distance", () => {
  assert.equal(nameAlpha(1000), 1);
  assert.equal(nameAlpha(5250), 0.5);
  assert.equal(nameAlpha(9000), 0);
});

test("a point is projected into CSS pixels, and refused behind the camera", () => {
  // an orthographic view: x and z (as y) straight to the screen, w = 1
  const m = new Float32Array(16);
  m[0] = 1 / 100; // x
  m[9] = -1 / 100; // z down the screen, as a map seen from above
  m[15] = 1;
  const out = new Float32Array(2);
  assert.equal(project(m, 50, 0, 50, 200, 100, 0, out), true);
  assert.deepEqual([...out], [150, 75]);
  assert.equal(project(m, 300, 0, 0, 200, 100, 10, out), false); // off to the right
  m[15] = -1;
  assert.equal(project(m, 0, 0, 0, 200, 100, 0, out), false);
});

test("a map position lands in the minimap's rectangle, clamped to the map", () => {
  const out = new Float32Array(2);
  const rect = { x: 8, y: 8, width: 200, height: 100 };
  minimapPoint(rect, { width: 8192, height: 4096 }, 4096, 1024, out);
  assert.deepEqual([...out], [108, 33]);
  minimapPoint(rect, { width: 8192, height: 4096 }, -62, 9000, out);
  assert.deepEqual([...out], [8, 108]);
  assert.equal(inside(rect, 100, 50), true);
  assert.equal(inside(rect, 300, 50), false);
  assert.equal(inside(null, 100, 50), false);
});

test("the layer's pixel ratio is capped as the render scale is", () => {
  assert.equal(layerRatio(3, true), 1.5);
  assert.equal(layerRatio(3, false), 2);
  assert.equal(layerRatio(1, false), 1);
});

test("a dark team colour is lightened for a name; a light one is kept", () => {
  assert.equal(legibleColour("rgb(255, 255, 0)"), "rgb(255, 255, 0)");
  const [r, g, b] = legibleColour("rgb(120, 20, 20)").match(/\d+/g).map(Number);
  assert.ok(r > 120 && g > 20 && b > 20);
  assert.ok((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 >= 0.44);
});
