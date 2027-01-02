// The overlays of a replay, run through the feature host. The skirmish runs them among its own.

import { layoutOf } from "../../ui/layout.mjs";
import { commanderTags } from "./commander-tags.mjs";
import { coverageView } from "./coverage-view.mjs";
import { createHost } from "./host.mjs";
import { createGhostLayer, createRingLayer, createShapeLayer } from "./layers.mjs";
import { mapMarks } from "./map-marks.mjs";
import { metalSpots } from "./metal-spots.mjs";
import { rangeRings } from "./range-rings.mjs";
import { reclaimFields } from "./reclaim-fields.mjs";
import { sensorCoverage } from "./sensor-coverage.mjs";
import { shields } from "./shields.mjs";
import { startBoxes } from "./start-boxes.mjs";
import { unitMarks } from "./unit-marks.mjs";
import { unitStates } from "./unit-states.mjs";

const OVERLAY_FEATURES = [
  rangeRings,
  commanderTags,
  metalSpots,
  sensorCoverage,
  coverageView,
  shields,
  unitStates,
  unitMarks,
  mapMarks,
  startBoxes,
  reclaimFields,
];

export function deviceOf(win = globalThis) {
  const coarse = win.matchMedia?.("(pointer: coarse)").matches === true;
  const layout = layoutOf({ width: win.innerWidth, height: win.innerHeight, coarse });
  return layout === "phone" ? "phone" : "desktop";
}

// `gameData` (game-data.mjs) is null on a page without LuaUI's data source: the features then guess.
export function overlayContext({
  viewer,
  canvas,
  root = document.body,
  read,
  mapMetal,
  gameData = null,
  openingFrames = 0,
  allFields = false,
}) {
  return {
    viewer,
    canvas,
    root,
    read,
    mapMetal,
    gameData,
    query: gameData?.query ?? null,
    openingFrames,
    allFields,
    rings: createRingLayer(viewer),
    ghosts: createGhostLayer(viewer),
    shapes: createShapeLayer(viewer),
  };
}

export const overlayOffers = ({ gameData }) =>
  gameData ? ["selection", "luaData"] : ["selection"];

export function startOverlays({ mode, ...page }) {
  const where = { mode, device: deviceOf(), offers: overlayOffers(page) };
  return createHost(
    OVERLAY_FEATURES,
    where,
    overlayContext({ ...page, allFields: mode === "replay" }),
  );
}
