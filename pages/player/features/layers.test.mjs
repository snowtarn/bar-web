import assert from "node:assert/strict";
import { test } from "node:test";
import { createGhostLayer, createRingLayer, createShapeLayer } from "./layers.mjs";

function fakeViewer() {
  return {
    shown: [],
    shapes: [],
    setRangeRings(rings) {
      this.shown = rings;
    },
    setGhosts(ghosts) {
      this.ghosts = ghosts;
    },
    setMinimapShapes(shapes) {
      this.shapes = shapes;
    },
  };
}

test("the viewer gets every feature's rings", () => {
  const viewer = fakeViewer();
  const layer = createRingLayer(viewer);
  layer.set("attack", ["a", "b"]);
  layer.set("metal", ["m"]);
  assert.deepEqual(viewer.shown, ["a", "b", "m"]);
});

test("a feature's rings are replaced, and cleared", () => {
  const viewer = fakeViewer();
  const layer = createRingLayer(viewer);
  layer.set("attack", ["a"]);
  layer.set("attack", ["c"]);
  layer.set("metal", ["m"]);
  layer.clear("attack");
  assert.deepEqual(viewer.shown, ["m"]);
});

test("the minimap's shapes are kept the same way", () => {
  const viewer = fakeViewer();
  const layer = createShapeLayer(viewer);
  layer.set("coverage", ["c"]);
  layer.set("boxes", ["b"]);
  layer.clear("coverage");
  assert.deepEqual(viewer.shapes, ["b"]);
});

test("the viewer gets every feature's ghosts", () => {
  const viewer = fakeViewer();
  const layer = createGhostLayer(viewer);
  layer.set("placement", ["a"]);
  layer.set("queue", ["q"]);
  layer.clear("placement");
  assert.deepEqual(viewer.ghosts, ["q"]);
});
