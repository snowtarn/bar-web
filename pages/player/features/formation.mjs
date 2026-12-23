// Formation moves feature: a right drag with units selected draws a formation line
// (BAR cmd_customformations2.lua). BAR's own widget assigns places and gives the orders
// (formation-line.mjs); the page only draws the line and the places.

import { CommandId, optionsOf } from "../../../renderer/ts/scene/dist/index.js";
import {
  createFormationLine,
  FORMATION_COMMANDS,
  formationDots,
  lineColour,
} from "./formation-line.mjs";
import { canvasPoint, groundUnder, isClick } from "./ground.mjs";
import { feature } from "./manifest.mjs";
import { createScreenLayer } from "./screen-layer.mjs";

const RIGHT_BUTTON = 2;
const MIN_POINT_PIXELS = 3; // pointer moves shorter than this add no point to the line
const DOT_PIXELS = 4;
const DASH = [6, 4];

export function formationCommand(state) {
  if (state.kind === "idle") return CommandId.Move;
  if (state.kind !== "command") return null;
  return FORMATION_COMMANDS.get(state.commandId) ?? null;
}

// The unit a line may be dragged back onto to give its own order instead: with nothing chosen
// only, a chosen command always draws the line (BAR cmd_customformations2 overriddenTarget).
export const pressedUnit = (state, unit) => (state.kind === "idle" ? unit : -1);

function drawLine(context, project, press, unitCount) {
  const screen = press.points.map(project);
  const [r, g, b] = lineColour(press.command);
  context.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.95)`;
  context.lineWidth = 2;
  context.setLineDash(DASH);
  context.beginPath();
  let drawing = false;
  for (const point of screen) {
    if (!point) drawing = false;
    else if (drawing) context.lineTo(point[0], point[1]);
    else {
      context.moveTo(point[0], point[1]);
      drawing = true;
    }
  }
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = `rgba(${r}, ${g}, ${b}, 0.6)`;
  for (const dot of formationDots(press.points, unitCount).map(project)) {
    if (!dot) continue;
    context.beginPath();
    context.arc(dot[0], dot[1], DOT_PIXELS, 0, 2 * Math.PI);
    context.fill();
  }
}

function create({ viewer, canvas, host, dataSource, mode }) {
  if (!dataSource) return {};
  const layer = createScreenLayer(viewer, canvas, "formation-line");
  const line = createFormationLine(dataSource.request);
  const made = { lines: 0, clicks: 0 };
  let press = null; // {down, last (CSS pixels), command, unit (under the press), points, drawing}
  const orders = () => host.part("orders");
  const viewport = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const groundAt = (at) => groundUnder(viewer, at, viewport());
  const unitAt = (at) => viewer.pick(at[0] * viewer.pixelRatio, at[1] * viewer.pixelRatio);

  let frame = 0;
  const draw = () => {
    if (press?.drawing)
      layer.draw((context, project) => drawLine(context, project, press, viewer.selection.length));
    else layer.clear();
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);

  const startDrawing = (e) => {
    press.drawing = true;
    line.start(press.command, press.points[0], optionsOf(e));
  };
  const addPoint = (at, e) => {
    const ground = groundAt(at);
    if (!ground) return;
    press.points.push(ground);
    press.last = at;
    line.add(ground, optionsOf(e));
  };
  // A drag back onto its starting unit is a click too: BAR keeps the command it would give there.
  const click = (at, e) => {
    made.clicks++;
    if (mode.state.kind === "idle") orders()?.rightClickAt(at, e);
    else orders()?.drop();
  };
  const finish = (taken, at, e) => {
    line.end(groundAt(at) ?? taken.points.at(-1), optionsOf(e));
    made.lines++;
    if (mode.state.kind === "command") orders()?.issued(false); // BAR drops the command
  };
  return {
    pointerDown(e) {
      if (e.button !== RIGHT_BUTTON || viewer.selection.length === 0) return false;
      const command = formationCommand(mode.state);
      const down = canvasPoint(canvas, e);
      const ground = groundAt(down);
      if (command === null || !ground) return false;
      viewer.releaseCameraDrag();
      press = {
        down,
        last: down,
        command,
        unit: pressedUnit(mode.state, unitAt(down)),
        points: [ground],
        drawing: false,
      };
      return true;
    },
    pointerMove(e) {
      if (!press) return;
      const at = canvasPoint(canvas, e);
      if (!press.drawing && isClick(press.down, at)) return;
      if (!press.drawing) startDrawing(e);
      if (Math.hypot(at[0] - press.last[0], at[1] - press.last[1]) >= MIN_POINT_PIXELS)
        addPoint(at, e);
    },
    pointerUp(e) {
      const taken = press;
      press = null;
      if (!taken) return;
      const at = canvasPoint(canvas, e);
      const backOnUnit = taken.unit >= 0 && unitAt(at) === taken.unit;
      if (taken.drawing && !backOnUnit) return finish(taken, at, e);
      if (taken.drawing) line.cancel();
      click(at, e);
    },
    pointerCancel() {
      if (press?.drawing) line.cancel();
      press = null;
    },
    report: () => ({ ...made, drawing: press?.drawing ?? false, draw: layer.cost() }),
    stop() {
      cancelAnimationFrame(frame);
      layer.remove();
    },
  };
}

export const formation = feature({
  id: "formation",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["orders", "selection", "luaData"],
  parts: ["overlay", "input"],
  priority: 22,
  create,
});
