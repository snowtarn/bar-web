// Reclaim fields feature: wrecks' metal and energy as tinted areas with their totals, as BAR's
// Reclaim Field Highlight shows them. A total moves off a metal spot's value, so that both can be
// read. LuaUI gathers them every two seconds, the page draws each frame.

import { clearOf } from "./label-thinning.mjs";
import { feature } from "./manifest.mjs";
import { pollEvery } from "./polling.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";
import {
  boxOf,
  fieldText,
  GRADIENT_START,
  KINDS,
  shownFields,
  smoothed,
  textPixels,
} from "./reclaim-model.mjs";
import { createScreenLayer } from "./screen-layer.mjs";

const POLL_MS = 2000; // gathering them holds the engine up
const MIN_PIXELS_SHOWN = 14; // a field smaller than this on the screen is left out

const LABEL_GAP = 2; // pixels between a total and a metal spot's value

const rgba = ([r, g, b, a], alpha = 1) => `rgba(${r}, ${g}, ${b}, ${a * alpha})`;

function projected(shape, field) {
  const points = shape(field.hull.map(([x, z]) => [x, field.y, z]));
  return points ? smoothed(points) : null;
}

function drawField(context, view, field, kind) {
  const points = projected(view.shape, field);
  if (!points) return;
  const box = boxOf(points);
  const width = box.x1 - box.x0;
  if (width < MIN_PIXELS_SHOWN) return;
  context.beginPath();
  context.moveTo(...points[0]);
  for (const [x, y] of points.slice(1)) context.lineTo(x, y);
  context.closePath();
  context.fillStyle = rgba(kind.fill);
  context.fill();
  context.fillStyle = edgeGradient(context, points, box, kind);
  context.fill();
  context.strokeStyle = rgba(kind.edge);
  context.lineWidth = 1.5;
  context.stroke();
  drawText(context, view, field, kind, width);
}

// The widget's gradient: clear up to GRADIENT_START of the way out, then up to GRADIENT_EDGE.
function edgeGradient(context, points, box, kind) {
  const x = (box.x0 + box.x1) / 2;
  const y = (box.y0 + box.y1) / 2;
  const reach = Math.max(...points.map((p) => Math.hypot(p[0] - x, p[1] - y)));
  const gradient = context.createRadialGradient(x, y, reach * GRADIENT_START, x, y, reach);
  gradient.addColorStop(0, rgba(kind.fill, 0));
  gradient.addColorStop(1, rgba([...kind.fill.slice(0, 3), kind.edgeAlpha]));
  return gradient;
}

function drawText(context, { project, metalLabels }, field, kind, width) {
  const middle = project([field.x, field.y, field.z]);
  if (!middle) return;
  const text = fieldText(field.value);
  const pixels = textPixels(width, kind.textScale);
  context.font = `600 ${pixels}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = Math.max(2, pixels / 6);
  const size = { width: context.measureText(text).width + context.lineWidth, height: pixels };
  const at = clearOf({ at: middle, ...size }, metalLabels, LABEL_GAP);
  context.strokeStyle = "rgba(0, 0, 0, 0.7)";
  context.strokeText(text, ...at);
  context.fillStyle = rgba(kind.text);
  context.fillText(text, ...at);
}

function drawFields(context, view, answer, shown) {
  for (const kind of ["energy", "metal"])
    for (const field of shownFields(answer[kind], shown))
      drawField(context, view, field, KINDS[kind]);
}

function create({ viewer, canvas, gameData, allFields, host }) {
  const settings = sharedRangeSettings();
  const layer = createScreenLayer(viewer, canvas, "reclaim-fields");
  let answer = { metal: [], energy: [] };
  let units = new Map();
  let forced = allFields; // a replay's toggle asks for them all, as BAR's key does
  let stopped = false;
  let frame = 0;
  gameData.units.then((found) => (units = found)).catch(() => {});
  const builderSelected = () =>
    [...viewer.selection].some((id) => units.get(viewer.units.def(id))?.builder);
  const poll = async () => {
    if (stopped || !settings.isOn("reclaimfields")) return;
    const found = await gameData.query("reclaim").catch(() => null);
    if (found && !stopped) answer = found;
  };
  const draw = () => {
    frame = requestAnimationFrame(draw);
    if (!settings.isOn("reclaimfields")) return layer.clear();
    const shown = { builderSelected: builderSelected(), forced };
    const metalLabels = host.part("metal-spots")?.labels() ?? [];
    layer.draw((context, project, shape) =>
      drawFields(context, { project, shape, metalLabels }, answer, shown),
    );
  };
  const stopPolling = pollEvery(POLL_MS, poll);
  frame = requestAnimationFrame(draw);
  return {
    // BAR binds it to no key by default.
    actions: { reclaim_highlight: () => (forced = !forced) },
    report: () => ({
      metal: answer.metal.length,
      energy: answer.energy.length,
      draw: layer.cost(),
    }),
    stop() {
      stopped = true;
      stopPolling();
      cancelAnimationFrame(frame);
      layer.remove();
    },
  };
}

export const reclaimFields = feature({
  id: "reclaim-fields",
  modes: ["replay", "skirmish"],
  devices: ["desktop"],
  needs: ["luaData", "selection"],
  actions: ["reclaim_highlight"],
  parts: ["overlay"],
  create,
});
