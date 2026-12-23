import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createScreenLayer } from "./screen-layer.mjs";

let cleared = [];
let style = {}; // of the layer made last
const context = { setTransform() {}, clearRect: (...rect) => cleared.push(rect) };
const layerElement = () => ({ style, getContext: () => context, remove() {} });
const canvas = { clientWidth: 100, clientHeight: 50, offsetLeft: 0, offsetTop: 0, after() {} };

beforeEach(() => {
  cleared = [];
  style = {};
  globalThis.document = { createElement: layerElement };
  globalThis.devicePixelRatio = 1;
});

afterEach(() => {
  delete globalThis.document;
  delete globalThis.devicePixelRatio;
});

test("a layer is drawn once over each frame of the viewer's", () => {
  const viewer = { framesDrawn: 1 };
  const layer = createScreenLayer(viewer, canvas, "test");
  let paints = 0;
  const draw = () => layer.draw(() => paints++);
  draw();
  draw();
  assert.equal(paints, 1);
  viewer.framesDrawn++;
  draw();
  assert.equal(paints, 2);
});

test("a cleared layer is drawn again over the same frame", () => {
  const layer = createScreenLayer({ framesDrawn: 1 }, canvas, "test");
  let paints = 0;
  layer.draw(() => paints++);
  layer.clear();
  layer.draw(() => paints++);
  assert.equal(paints, 2);
});

test("a layer with nothing on it is hidden", () => {
  const layer = createScreenLayer({ framesDrawn: 1 }, canvas, "test");
  assert.equal(style.visibility, "hidden");
  layer.draw(() => {});
  assert.equal(style.visibility, "visible");
  layer.clear();
  assert.equal(style.visibility, "hidden");
});

test("nothing is drawn over the minimap", () => {
  const minimapPlace = { x: 8, y: 9, width: 40, height: 20 };
  const layer = createScreenLayer({ framesDrawn: 1, minimapPlace }, canvas, "test");
  layer.draw(() => cleared.push("painted"));
  assert.deepEqual(cleared.slice(-2), ["painted", [8, 9, 40, 20]]);
});
