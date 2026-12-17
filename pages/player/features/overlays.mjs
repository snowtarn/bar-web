// The overlays the replayer and the skirmish share: range rings and metal spots, run through the
// feature host.

import { layoutOf } from "../../ui/layout.mjs";
import { coverageView } from "./coverage-view.mjs";
import { createHost } from "./host.mjs";
import { createGhostLayer, createRingLayer, createShapeLayer } from "./layers.mjs";
import { metalSpots } from "./metal-spots.mjs";
import { rangeRings } from "./range-rings.mjs";
import { sensorCoverage } from "./sensor-coverage.mjs";

const OVERLAY_FEATURES = [rangeRings, metalSpots, sensorCoverage, coverageView];

export function deviceOf(win = globalThis) {
  const coarse = win.matchMedia?.("(pointer: coarse)").matches === true;
  const layout = layoutOf({ width: win.innerWidth, height: win.innerHeight, coarse });
  return layout === "phone" ? "phone" : "desktop";
}

// A replay has no `gameData`: the features then guess.
export function overlayContext({
  viewer,
  canvas,
  root = document.body,
  read,
  mapMetal,
  gameData = null,
}) {
  return {
    viewer,
    canvas,
    root,
    read,
    mapMetal,
    gameData,
    rings: createRingLayer(viewer),
    ghosts: createGhostLayer(viewer),
    shapes: createShapeLayer(viewer),
  };
}

export function startOverlays({ mode, ...page }) {
  const where = { mode, device: deviceOf(), offers: ["selection"] };
  return createHost(OVERLAY_FEATURES, where, overlayContext(page));
}
