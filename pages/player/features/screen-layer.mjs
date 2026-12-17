// A 2D canvas over the view for features that draw world shapes on the screen, projected with the
// view's camera each drawn frame. It takes no input. Everything is in CSS pixels.

import { screenPoint, screenPolygon } from "./screen-point.mjs";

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

export function createScreenLayer(viewer, canvas, className) {
  const layer = layerOf(canvas, className);
  let drawn = false;
  const cost = { draws: 0, ms: 0, maxMs: 0 };
  const project = (point) =>
    screenPoint(viewer.viewProjection, point, canvas.clientWidth, canvas.clientHeight);
  const shape = (points) =>
    screenPolygon(viewer.viewProjection, points, canvas.clientWidth, canvas.clientHeight);
  const cleared = () => {
    const ratio = fitLayer(layer, canvas);
    const context = layer.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    return context;
  };
  return {
    draw(paint) {
      const started = performance.now();
      paint(cleared(), project, shape);
      drawn = true;
      const ms = performance.now() - started;
      cost.draws++;
      cost.ms += ms;
      cost.maxMs = Math.max(cost.maxMs, ms);
    },
    clear() {
      if (drawn) cleared();
      drawn = false;
    },
    project,
    shape,
    cost: () => ({ ...cost }),
    remove: () => layer.remove(),
  };
}
