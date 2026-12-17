import assert from "node:assert/strict";
import { test } from "node:test";
import { screenPoint, screenPointAnywhere, screenPolygon } from "./screen-point.mjs";

// x and y pass through, z is the distance (w = z): column-major.
const MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0];

test("the middle of the picture is the middle of the canvas", () => {
  assert.deepEqual(screenPoint(MATRIX, [0, 0, 2], 800, 600), [400, 300]);
});

test("up in the world is up on the canvas", () => {
  const [, py] = screenPoint(MATRIX, [0, 1, 2], 800, 600);
  assert.ok(py < 300);
});

test("a point behind the camera or outside the picture has no place", () => {
  assert.equal(screenPoint(MATRIX, [0, 0, -1], 800, 600), null);
  assert.equal(screenPoint(MATRIX, [5, 0, 1], 800, 600), null);
});

test("a point outside the picture has a place when asked for anywhere", () => {
  const [px] = screenPointAnywhere(MATRIX, [5, 0, 1], 800, 600);
  assert.ok(px > 800);
  assert.equal(screenPointAnywhere(MATRIX, [0, 0, -1], 800, 600), null);
});

test("a shape partly outside the picture keeps all its corners", () => {
  const square = [
    [-5, -1, 2],
    [5, -1, 2],
    [5, 1, 2],
    [-5, 1, 2],
  ];
  const shape = screenPolygon(MATRIX, square, 800, 600);
  assert.equal(shape.length, 4);
  assert.ok(shape[1][0] > 800);
});

test("a shape partly behind the camera is cut where it passes the camera", () => {
  const across = [
    [0, 0, -1],
    [1, 0, 1],
    [-1, 0, 1],
  ];
  const shape = screenPolygon(MATRIX, across, 800, 600);
  assert.equal(shape.length, 4); // the corner behind is replaced by the two crossings
  assert.ok(shape.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
});

test("a shape wholly behind the camera has no place", () => {
  const behind = [
    [0, 0, -1],
    [1, 0, -1],
    [0, 1, -1],
  ];
  assert.equal(screenPolygon(MATRIX, behind, 800, 600), null);
});
