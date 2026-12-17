// A formation line, a right drag with units selected (BAR's custom formations): its points go to
// BAR's own widget through the data source (skirmish/widgets/luaui-orders.mjs, "formation"), which places
// the units and gives the orders; the page only draws the line and BAR's formation dots meanwhile.
// lineColour is BAR's (BAR cmd_customformations2.lua SetColor).

import { CommandId, RenderInterface } from "../../../renderer/ts/scene/dist/index.js";

const UNLOAD_UNIT = 81; // the engine's CMD_UNLOAD_UNIT: the widget unloads units one by one

export const FORMATION_COMMANDS = new Map([
  [CommandId.Move, CommandId.Move],
  [CommandId.Fight, CommandId.Fight],
  [CommandId.Attack, CommandId.Attack],
  [CommandId.Patrol, CommandId.Patrol],
  [CommandId.UnloadUnits, UNLOAD_UNIT],
]);

const ADD = "formation add";
const MAX_TEXT = RenderInterface.MAX_COMMAND_TEXT; // the texts are ASCII: one byte a character

const pair = ([x, , z]) => `${Math.round(x)} ${Math.round(z)}`;

export function addRequests(points) {
  const texts = [];
  let text = ADD;
  for (const point of points) {
    const next = `${text} ${pair(point)}`;
    if (next.length > MAX_TEXT) {
      texts.push(text);
      text = `${ADD} ${pair(point)}`;
    } else text = next;
  }
  if (text !== ADD) texts.push(text);
  return texts;
}

const distance = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2]);

// Measured on the ground plane, as the widget does.
function pointAlong(points, along) {
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const step = distance(a, b);
    if (walked + step >= along && step > 0) {
      const t = (along - walked) / step;
      return a.map((v, k) => v + ((b[k] ?? 0) - v) * t);
    }
    walked += step;
  }
  return points.at(-1);
}

export function formationDots(points, count) {
  if (points.length < 2 || count < 2) return [];
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
  return Array.from({ length: count }, (_, i) => pointAlong(points, (length * i) / (count - 1)));
}

export function lineColour(command) {
  if (command === CommandId.Move) return [128, 255, 128];
  if (command === CommandId.Attack) return [255, 51, 51];
  if (command === UNLOAD_UNIT) return [255, 255, 0];
  return [128, 128, 255];
}

// One request at a time, so the command ring never fills.
function serial() {
  let tail = Promise.resolve();
  return (step) => {
    tail = tail.then(step).catch(() => {});
    return tail;
  };
}

const placeText = ([x, , z]) => `${Math.round(x)} ${Math.round(z)}`;

export function createFormationLine(request) {
  const queue = serial();
  let pending = [];
  let scheduled = false;
  const sendPending = (options) => {
    scheduled = false;
    const texts = addRequests(pending);
    pending = [];
    return Promise.all(texts.map((text) => request(text, options)));
  };
  return {
    start: (command, point, options) =>
      queue(() => request(`formation start ${command} ${placeText(point)}`, options)),
    add(point, options) {
      pending.push(point);
      if (scheduled) return;
      scheduled = true;
      queue(() => sendPending(options));
    },
    end(point, options) {
      queue(() => sendPending(options));
      return queue(() => request(`formation end ${placeText(point)}`, options));
    },
    cancel() {
      pending = [];
      return queue(() => request("formation cancel"));
    },
  };
}
