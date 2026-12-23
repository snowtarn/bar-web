// Metal spots (a feature): a ring and value label per spot (BAR gui_metalspots.lua). Values on by
// default, unlike BAR: the project owner's decision. A skirmish uses BAR's own spots and dims
// taken ones; a replay guesses them from the metal map (metal-model.mjs).

import { element } from "../../ui/dom.mjs";
import { knowsUnit } from "../viewer/seen.mjs";
import { overlaps, thinLabels } from "./label-thinning.mjs";
import { feature } from "./manifest.mjs";
import { drawnSpots, findSpots, occupiedSpots, spotsOf } from "./metal-model.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";
import { screenPoint } from "./screen-point.mjs";

const RING = { width: 1.5, colour: [0.6, 0.9, 1.0, 0.75] };
const TAKEN_ALPHA = 0.25;
const REFRESH_MS = 250;
const LABEL_GAP = 2; // pixels

function ringsOf(spots, occupied) {
  return spots.map((s, i) => ({
    unit: -1,
    x: s.x,
    z: s.z,
    radius: s.radius,
    width: RING.width,
    colour: occupied[i] ? [...RING.colour.slice(0, 3), TAKEN_ALPHA] : RING.colour,
  }));
}

// Those the shown team knows of: a spot taken in the fog of war looks free, as in BAR.
export function extractorPlaces(viewer, extractors) {
  const { units } = viewer;
  const places = [];
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    if (extractors.has(units.def(id)) && knowsUnit(viewer, id)) {
      const [x, , z] = units.position(id);
      places.push({ x, z });
    }
  }
  return places;
}

function labelsOf(root, spots) {
  const layer = element("div", { id: "metal-spots" });
  const labels = spots.map((s) =>
    element("span", { className: "metal-spot", textContent: s.text }),
  );
  layer.append(...labels);
  root.append(layer);
  return { layer, labels };
}

// 0 before layout: the label is then not thinned yet.
function sizeOf(label, sizes, i) {
  if (!sizes[i] && label.offsetWidth > 0)
    sizes[i] = { width: label.offsetWidth, height: label.offsetHeight };
  return sizes[i] ?? { width: 0, height: 0 };
}

// Writes only what changed, so a label that stays put costs nothing.
export function writeLabel(label, place, written) {
  if (written.hidden !== place.hidden) label.hidden = written.hidden = place.hidden;
  if (written.opacity !== place.opacity) label.style.opacity = written.opacity = place.opacity;
  if (place.transform !== null && written.transform !== place.transform)
    label.style.transform = written.transform = place.transform;
}

// A label over the minimap would read as a mark on it.
export function offMinimap(label, place) {
  if (!place || !label.at) return label;
  const { x, y, width, height } = place;
  const minimap = { at: [x + width / 2, y + height / 2], width, height };
  return overlaps(label, minimap) ? { ...label, at: null } : label;
}

// Returns the labels shown, with their places and sizes in CSS pixels.
function placeLabels(viewer, canvas, { spots, labels, occupied, sizes, written }) {
  const { width, height } = canvas.getBoundingClientRect();
  const placed = spots.map((s, i) => ({
    at: screenPoint(
      viewer.viewProjection,
      [s.x, viewer.groundHeight(s.x, s.z), s.z],
      width,
      height,
    ),
    ...sizeOf(labels[i], sizes, i),
    rank: Number(s.text),
  }));
  const free = placed.map((label) => offMinimap(label, viewer.minimapPlace));
  const shown = thinLabels(free, LABEL_GAP);
  placed.forEach(({ at }, i) => {
    const place = {
      hidden: !shown[i],
      opacity: occupied[i] ? String(TAKEN_ALPHA) : "",
      transform: at ? `translate(${at[0]}px, ${at[1]}px) translate(-50%, -50%)` : null,
    };
    writeLabel(labels[i], place, written[i]);
  });
  return placed.filter((_, i) => shown[i]);
}

function show(
  { viewer, rings, root, canvas },
  { spots: found, extractorRadius },
  extractors,
  seen,
) {
  const settings = sharedRangeSettings();
  const spots = drawnSpots(found, extractorRadius);
  const { layer, labels } = labelsOf(root, spots);
  const sizes = [];
  let occupied = spots.map(() => false);
  const look = () => {
    if (extractors) occupied = occupiedSpots(spots, extractorPlaces(viewer, extractors));
    seen.spots = spots.map((spot, i) => ({ x: spot.x, z: spot.z, occupied: occupied[i] }));
  };
  const written = spots.map(() => ({}));
  let frame = 0;
  const update = () => {
    const on = settings.isOn("metalspots");
    const hidden = !on || !settings.isOn("metalvalues");
    if (layer.hidden !== hidden) layer.hidden = hidden;
    rings.set("metal", on ? ringsOf(spots, occupied) : []);
    seen.values = !layer.hidden;
    seen.labels = hidden
      ? []
      : placeLabels(viewer, canvas, { spots, labels, occupied, sizes, written });
    frame = requestAnimationFrame(update);
  };
  const timer = setInterval(look, REFRESH_MS);
  look();
  update();
  return () => {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    layer.remove();
    rings.clear("metal");
  };
}

// The engine's spots where the page has them, else a guess from the map's metal map.
export async function metalFrom({ gameData, mapMetal }) {
  const found = gameData
    ? await Promise.all([gameData.spots, gameData.units]).catch(() => null)
    : null;
  if (found) return engineSpots(...found);
  const metal = mapMetal ? await mapMetal : null;
  return metal ? guessed(metal) : null;
}

function engineSpots(answer, units) {
  const extractors = new Set([...units.values()].filter((u) => u.extractsMetal).map((u) => u.id));
  return [{ spots: spotsOf(answer), extractorRadius: answer.extractorRadius }, extractors];
}

const guessed = (metal) => [
  { spots: findSpots(metal.size, metal), extractorRadius: metal.extractorRadius },
  null,
];

function create(context) {
  let remove = null;
  let stopped = false;
  const seen = { spots: [], values: false, labels: [] };
  metalFrom(context).then((found) => {
    if (found && !stopped) remove = show(context, ...found, seen);
  });
  const settings = sharedRangeSettings();
  const toggleValues = () => settings.set("metalvalues", !settings.isOn("metalvalues"));
  return {
    // BAR's ShowMetalMap key toggles the values.
    actions: { showmetalmap: toggleValues },
    report: () => ({ spots: seen.spots, values: seen.values }),
    // Those shown: what is drawn over them keeps clear of them (reclaim-fields.mjs).
    labels: () => seen.labels,
    stop() {
      stopped = true;
      remove?.();
    },
  };
}

export const metalSpots = feature({
  id: "metal-spots",
  modes: ["replay", "recorded", "skirmish", "scenario"],
  devices: ["desktop", "phone"],
  actions: ["showmetalmap"],
  parts: ["overlay", "panel", "settings"],
  create,
});
