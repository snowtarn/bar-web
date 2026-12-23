// Area orders (a feature): with an area command chosen, a left drag draws a circle on the ground
// and the release gives the order through LuaUI's CommandNotify first, where BAR's widgets such as
// area mex take theirs. A click without a drag stays the orders feature's.

import { optionsOf } from "../../../renderer/ts/scene/dist/index.js";
import { areaColour, areaParams, circlePoints, minimapArea } from "./area-model.mjs";
import { canvasPoint, groundUnder, isClick } from "./ground.mjs";
import { feature } from "./manifest.mjs";
import { AREA_TYPES } from "./orders.mjs";
import { createScreenLayer } from "./screen-layer.mjs";

const LEFT_BUTTON = 0;
const SHAPES = "area-orders"; // this feature's shapes on the minimap

// (engine CGuiHandler::DrawSelectCircle)
const FILL_ALPHA = 0.25;
const CENTRE_ALPHA = 0.9;
const CENTRE_HEIGHT = 128;
const CENTRE_PIXELS = 2;

function drawCentre(context, project, viewer, commandId, [x, , z]) {
  const base = project([x, viewer.groundHeight(x, z), z]);
  const top = project([x, viewer.groundHeight(x, z) + CENTRE_HEIGHT, z]);
  if (!base || !top) return;
  context.beginPath();
  context.moveTo(...base);
  context.lineTo(...top);
  Object.assign(context, {
    globalCompositeOperation: "source-over",
    strokeStyle: areaColour(commandId, CENTRE_ALPHA),
    lineWidth: CENTRE_PIXELS,
  });
  context.stroke();
}

// A large area seen close up runs past the camera: only the part in front of it is drawn.
function drawArea(context, { project, shape }, viewer, commandId, params) {
  const [x, , z, radius] = params;
  const screen = shape(
    circlePoints([x, z], radius).map(([px, pz]) => [px, viewer.groundHeight(px, pz), pz]),
  );
  if (!screen) return;
  context.beginPath();
  context.moveTo(...screen[0]);
  for (const point of screen.slice(1)) context.lineTo(...point);
  context.closePath();
  Object.assign(context, {
    globalCompositeOperation: "lighter",
    fillStyle: areaColour(commandId, FILL_ALPHA),
  });
  context.fill();
  drawCentre(context, project, viewer, commandId, params);
}

function create({ viewer, canvas, host, channel, shapes = null }) {
  const layer = createScreenLayer(viewer, canvas, "area-orders");
  const counts = { given: 0, refused: 0, clicks: 0 };
  const orders = () => host.part("orders");
  const viewport = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const groundAt = (at) => groundUnder(viewer, at, viewport());
  const areaCommand = () => {
    const id = orders()?.chosenCommand?.() ?? null;
    if (id === null || id <= 0) return null;
    return AREA_TYPES.has(orders().describe?.(id)?.type) ? id : null;
  };
  let press = null; // down in CSS pixels, from on the ground
  const clear = () => {
    layer.clear();
    shapes?.clear(SHAPES);
  };
  const end = () => {
    press = null;
    clear();
  };
  const paramsOf = (taken, to) =>
    areaParams(taken.from, to, orders()?.describe?.(taken.commandId)?.radius);
  const give = (taken, to, e) => {
    const given = channel.order(taken.commandId, paramsOf(taken, to), optionsOf(e));
    counts[given ? "given" : "refused"]++;
    if (given) orders()?.issued?.(e.shiftKey);
  };
  return {
    pointerDown(e) {
      const commandId = e.button === LEFT_BUTTON ? areaCommand() : null;
      const down = canvasPoint(canvas, e);
      const from = commandId === null ? null : groundAt(down);
      if (!from) return false;
      press = { commandId, down, from };
      return true;
    },
    pointerMove(e) {
      const at = canvasPoint(canvas, e);
      const to = press && !isClick(press.down, at) ? groundAt(at) : null;
      if (!to) return clear();
      const params = paramsOf(press, to);
      shapes?.set(SHAPES, [minimapArea(press.commandId, params)]);
      layer.draw((context, project, shape) =>
        drawArea(context, { project, shape }, viewer, press.commandId, params),
      );
    },
    pointerUp(e) {
      const taken = press;
      end();
      if (!taken) return;
      const at = canvasPoint(canvas, e);
      const to = isClick(taken.down, at) ? null : groundAt(at);
      if (to) give(taken, to, e);
      else {
        counts.clicks++;
        orders()?.giveAt?.(at, e);
      }
    },
    pointerCancel: end,
    report: () => ({ ...counts, draw: layer.cost() }),
    stop() {
      shapes?.clear(SHAPES);
      layer.remove();
    },
  };
}

export const areaOrders = feature({
  id: "area-orders",
  modes: ["skirmish", "scenario"],
  devices: ["desktop"],
  needs: ["orders", "luaData"],
  parts: ["overlay", "input"],
  priority: 22,
  create,
});
