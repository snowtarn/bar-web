// A 2D canvas over the view for features that draw world shapes on the screen, projected with the
// view's camera each drawn frame. The minimap, part of the view, stays free of them. The canvas
// takes no input. Everything is in CSS pixels.

import { screenPoint, screenPointAnywhere, screenPolygon } from "./screen-point.mjs";

function layerOf(canvas, className) {
  const layer = document.createElement("canvas");
  layer.className = className;
  Object.assign(layer.style, { position: "absolute", pointerEvents: "none", zIndex: 1 });
  canvas.after(layer);
  return layer;
}

// Returns the device pixel ratio.
function fitLayer(layer, canvas) {
  const ratio = devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (layer.width === width && layer.height === height) return ratio;
  Object.assign(layer.style, {
    left: `${canvas.offsetLeft}px`,
    top: `${canvas.offsetTop}px`,
    width: `${canvas.clientWidth}px`,
    height: `${canvas.clientHeight}px`,
  });
  layer.width = width;
  layer.height = height;
  return ratio;
}

// An empty layer is hidden: Chrome can lose a clear that nothing is drawn after, and then keeps
// showing the picture before it.
const show = (layer, on) => (layer.style.visibility = on ? "visible" : "hidden");

export function createScreenLayer(viewer, canvas, className) {
  const layer = layerOf(canvas, className);
  show(layer, false);
  let drawn = false;
  let drawnFor = null; // the viewer's frame the layer was last drawn over
  const cost = { draws: 0, ms: 0, maxMs: 0 };
  const project = (point) =>
    screenPoint(viewer.viewProjection, point, canvas.clientWidth, canvas.clientHeight);
  const shape = (points) =>
    screenPolygon(viewer.viewProjection, points, canvas.clientWidth, canvas.clientHeight);
  // A line's two ends, which may lie outside the picture; null when one is behind the camera.
  const line = (...ends) => {
    const size = [canvas.clientWidth, canvas.clientHeight];
    const at = ends.map((point) => screenPointAnywhere(viewer.viewProjection, point, ...size));
    return at.every(Boolean) ? at : null;
  };
  const cleared = () => {
    const ratio = fitLayer(layer, canvas);
    const context = layer.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    return context;
  };
  const freeMinimap = () => {
    const place = viewer.minimapPlace;
    if (place) layer.getContext("2d").clearRect(place.x, place.y, place.width, place.height);
  };
  return {
    // Once per frame of the viewer's: over the same picture, a layer drawn again looks the same.
    draw(paint) {
      if (drawn && viewer.framesDrawn === drawnFor) return;
      drawnFor = viewer.framesDrawn;
      const started = performance.now();
      paint(cleared(), project, shape);
      freeMinimap();
      show(layer, true);
      drawn = true;
      const ms = performance.now() - started;
      cost.draws++;
      cost.ms += ms;
      cost.maxMs = Math.max(cost.maxMs, ms);
    },
    clear() {
      if (!drawn) return;
      cleared();
      show(layer, false);
      drawn = false;
    },
    project,
    shape,
    line,
    cost: () => ({ ...cost }),
    remove: () => layer.remove(),
  };
}
