// Where the pointer is on the map, and what counts as a click.

import { inputSettings } from "./input-settings.mjs";

export function isClick(down, up, slop = inputSettings.dragThreshold) {
  return Math.hypot(up[0] - down[0], up[1] - down[1]) <= slop;
}

export function canvasPoint(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

// Where the ray first meets the terrain, as the engine traces it.
export function groundUnder(viewer, at, viewport) {
  return viewer.groundAt(at, viewport);
}
