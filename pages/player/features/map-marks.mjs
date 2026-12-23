// What players draw on the map: the points and lines this player or the shown team may see, asked
// of the engine twice a second (it keeps what LuaUI's MapDrawCmd tells it). On the map a point is a
// pole with its label and a line a line, as the engine draws them (InMapDrawView.cpp); on the
// minimap a point is a fading ring.

import { cssColour } from "../ui/colour.mjs";
import { feature } from "./manifest.mjs";
import { aliveMarks, markShape, ringedMarks, seenMarks } from "./map-marks-model.mjs";
import { pollEvery } from "./polling.mjs";
import { createScreenLayer } from "./screen-layer.mjs";

const POLL_MS = 500;
const POLE = 100; // elmos
const LINE_WIDTH = 3; // pixels
const DOT_RADIUS = 5;
const LABEL_GAP = 6;
const LABEL_FONT = "600 14px system-ui, sans-serif";
const OUTLINE = "rgba(0, 0, 0, 0.75)";
const ALPHA = 0.9;

const colourOf = (mark) => cssColour(mark.color, ALPHA);

// The mark's line on the screen, a point's being its pole, or null where it is not in view.
function lineOf({ line, height }, mark) {
  const from = [mark.x, height(mark.x, mark.z), mark.z];
  if (mark.type === "point") return line(from, [mark.x, from[1] + POLE, mark.z]);
  return line(from, [mark.x2, height(mark.x2, mark.z2), mark.z2]);
}

function strokeLine(context, [from, to], colour, width) {
  context.beginPath();
  context.moveTo(...from);
  context.lineTo(...to);
  context.strokeStyle = colour;
  context.lineWidth = width;
  context.stroke();
}

function drawDot(context, [x, y], colour) {
  context.beginPath();
  context.arc(x, y, DOT_RADIUS, 0, 2 * Math.PI);
  context.fillStyle = colour;
  context.fill();
  context.strokeStyle = OUTLINE;
  context.lineWidth = 1.5;
  context.stroke();
}

function drawLabel(context, [x, y], text, colour) {
  const at = [x, y - DOT_RADIUS - LABEL_GAP];
  context.lineWidth = 3;
  context.strokeStyle = OUTLINE;
  context.strokeText(text, ...at);
  context.fillStyle = colour;
  context.fillText(text, ...at);
}

// The dark edges go under all the colours, so that a drawing of many lines is one stroke.
function drawMarks(context, view, marks) {
  const drawn = marks
    .map((mark) => ({ mark, line: lineOf(view, mark), colour: colourOf(mark) }))
    .filter(({ line }) => line);
  const points = drawn.filter(({ mark }) => mark.type === "point");
  Object.assign(context, { lineCap: "round", lineJoin: "round", font: LABEL_FONT });
  Object.assign(context, { textAlign: "center", textBaseline: "bottom" });
  for (const { line } of drawn) strokeLine(context, line, OUTLINE, LINE_WIDTH + 2);
  for (const { line, colour } of drawn) strokeLine(context, line, colour, LINE_WIDTH);
  for (const { line, colour } of points) drawDot(context, line[1], colour);
  for (const { mark, line, colour } of points)
    if (mark.label) drawLabel(context, line[1], mark.label, colour);
}

function create({ viewer, canvas, shapes, query }) {
  const layer = createScreenLayer(viewer, canvas, "map-marks");
  let marks = [];
  let last = 0; // the newest mark read
  let stopped = false;
  let frame = 0;
  const seen = () => seenMarks(marks, viewer.sight.allyTeam);
  const view = {
    line: layer.line,
    height: (x, z) => Math.max(0, viewer.groundHeight(x, z)), // on the water, not under it
  };
  const poll = async () => {
    const answer = await query(`marks ${last}`).catch(() => null);
    if (stopped || !answer) return;
    last = answer.last ?? last;
    const now = answer.frame ?? 0;
    marks = aliveMarks(marks, answer, now);
    shapes.set(
      "map-marks",
      ringedMarks(seen(), now).map((mark) => markShape(mark, now)),
    );
  };
  const draw = () => {
    frame = requestAnimationFrame(draw);
    const shown = seen();
    if (shown.length === 0) return layer.clear();
    layer.draw((context) => drawMarks(context, view, shown));
  };
  const stopPolling = pollEvery(POLL_MS, poll);
  frame = requestAnimationFrame(draw);
  return {
    report: () => ({ marks: seen().map((m) => [m.x, m.z]), draw: layer.cost() }),
    stop() {
      stopped = true;
      stopPolling();
      cancelAnimationFrame(frame);
      layer.remove();
      shapes.clear("map-marks");
    },
  };
}

export const mapMarks = feature({
  id: "map-marks",
  modes: ["replay", "skirmish"],
  devices: ["desktop"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
