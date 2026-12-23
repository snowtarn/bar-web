import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cellHeight,
  EDGE_BAND,
  EDGE_BEND,
  edgeAlpha,
  edgeColour,
  edgeDrop,
  mirrored,
  outside,
} from "./map-edge.ts";

const SIZE = 6144;

test("a point on the map mirrors itself", () => {
  assert.equal(mirrored(100, SIZE), 100);
  assert.equal(mirrored(SIZE, SIZE), SIZE);
});

test("a point beyond an edge mirrors the point as far inside", () => {
  assert.equal(mirrored(-300, SIZE), 300);
  assert.equal(mirrored(SIZE + 300, SIZE), SIZE - 300);
});

test("outside is the distance beyond the nearer edge, 0 on the map", () => {
  assert.equal(outside(500, SIZE), 0);
  assert.equal(outside(-250, SIZE), 250);
  assert.equal(outside(SIZE + 40, SIZE), 40);
});

test("the ground drops by the square of the distance over the bend", () => {
  assert.equal(edgeDrop(0, 0), 0);
  assert.equal(edgeDrop(EDGE_BEND, 0), 1);
  assert.equal(edgeDrop(3 * EDGE_BEND, EDGE_BEND), 10);
});

test("the extension is whole near the map and gone at the band's end", () => {
  assert.equal(edgeAlpha(0, 0, SIZE, SIZE), 1);
  assert.equal(edgeAlpha(0.4 * SIZE, 0, SIZE, SIZE), 1);
  assert.ok(edgeAlpha(0.5 * SIZE, 0, SIZE, SIZE) < 1);
  assert.ok(Math.abs(edgeAlpha(EDGE_BAND * SIZE, 0, SIZE, SIZE)) < 1e-9);
});

test("a corner fades by both distances", () => {
  const side = edgeAlpha(0.35 * SIZE, 0, SIZE, SIZE);
  const corner = edgeAlpha(0.35 * SIZE, 0.35 * SIZE, SIZE, SIZE);
  assert.ok(corner < side);
});

test("the colour keeps its chroma at a third of the luminance", () => {
  const grey = edgeColour([0.5, 0.5, 0.5]);
  for (const c of grey) assert.ok(Math.abs(c - 0.15) < 1e-9);
  const [r, g] = edgeColour([0.6, 0.4, 0.4]);
  assert.ok(Math.abs(r - g - 0.2) < 1e-9);
});

test("a grid cell is two flat triangles that meet along its diagonal", () => {
  const heights = [0, 10, 20, 100] as const;
  assert.deepEqual(
    [cellHeight(0, 0, heights), cellHeight(1, 0, heights), cellHeight(0, 1, heights)],
    [0, 10, 20],
  );
  assert.equal(cellHeight(1, 1, heights), 100);
  assert.equal(cellHeight(0.5, 0.5, heights), 15); // between 10 and 20, whatever the others are
  assert.equal(cellHeight(0.5, 0, heights), 5);
});
