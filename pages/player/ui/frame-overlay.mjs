// The opt-in frame overlay: frame rate and time with a history graph, drawn against simulated
// frames, units drawn, ping and renderer. Each display frame only records its time; the text and
// graph are written four times a second.

import { DomWriter, element } from "../../ui/dom.mjs";
import { FrameHistory, frameTicker, ratePerSecond } from "./frame-history.mjs";

const REFRESH_MS = 250;
const GRAPH_W = 120; // CSS pixels
const GRAPH_H = 24;
const GRAPH_MS = 50; // frame time at the graph's top
const GUIDES_MS = [16.7, 33.3]; // 60 and 30 frames a second

function graphCanvas() {
  const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
  const canvas = element("canvas", { width: GRAPH_W * ratio, height: GRAPH_H * ratio });
  canvas.style.width = `${GRAPH_W}px`;
  canvas.style.height = `${GRAPH_H}px`;
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  return { canvas, context };
}

function drawGraph(context, history) {
  context.clearRect(0, 0, GRAPH_W, GRAPH_H);
  const y = (ms) => GRAPH_H - (Math.min(ms, GRAPH_MS) / GRAPH_MS) * GRAPH_H;
  context.fillStyle = "rgba(255, 255, 255, 0.18)";
  for (const ms of GUIDES_MS) context.fillRect(0, Math.round(y(ms)), GRAPH_W, 1);
  const step = GRAPH_W / history.size;
  const start = history.size - history.count;
  for (let i = 0; i < history.count; i++) {
    const ms = history.at(i);
    context.fillStyle = ms > 34 ? "#ffb347" : "#8fd18f";
    context.fillRect((start + i) * step, y(ms), Math.max(1, step - 0.2), GRAPH_H - y(ms));
  }
}

function rate(x) {
  return x === null ? "–" : `${Math.round(x)}`;
}

export function overlayLines({ meanMs, maxMs, drawnPerSecond, simPerSecond, drawn, ping = null }) {
  const fps = meanMs > 0 ? 1000 / meanMs : 0;
  return [
    `${Math.round(fps)} fps · ${meanMs.toFixed(1)} ms (max ${maxMs.toFixed(0)})`,
    `drawn ${rate(drawnPerSecond)}/s · sim ${rate(simPerSecond)}/s`,
    `units ${drawn.models + drawn.icons + drawn.others} drawn · ${drawn.models} models`,
    ping === null ? "" : `ping ${Math.round(ping)} ms`,
  ];
}

export function ownPing(players, self) {
  if (!self) return null;
  const me = (players ?? []).find((player) => player.name === self);
  return me ? me.ping : null;
}

export function mountFrameOverlay(root, { viewer, renderer = () => "", ping = () => null }) {
  const history = new FrameHistory();
  const lines = [0, 1, 2, 3].map(() => element("div"));
  const below = element("div", { className: "renderer" });
  const { canvas, context } = graphCanvas();
  const box = element("div", { id: "frame-overlay", className: "ui", hidden: true }, [
    lines[0],
    canvas,
    lines[1],
    lines[2],
    lines[3],
    below,
  ]);
  box.setAttribute("aria-hidden", "true");
  root.append(box);
  const writer = new DomWriter();
  let previous = null;
  const refresh = (now) => {
    const drawn = viewer.framesDrawn;
    const sim = viewer.units.frame;
    const text = overlayLines({
      meanMs: history.meanMs(),
      maxMs: history.maxMs(),
      drawnPerSecond:
        previous && ratePerSecond({ at: previous.at, value: previous.drawn }, now, drawn),
      simPerSecond: previous && ratePerSecond({ at: previous.at, value: previous.sim }, now, sim),
      drawn: viewer.drawn,
      ping: ping(),
    });
    previous = { at: now, drawn, sim };
    for (const [i, t] of text.entries()) {
      writer.text(lines[i], t);
      lines[i].hidden = t === "";
    }
    writer.text(below, renderer());
    drawGraph(context, history);
  };
  const tick = frameTicker(history, REFRESH_MS, refresh);
  return {
    element: box,
    get shown() {
      return !box.hidden;
    },
    show(on) {
      box.hidden = !on;
      history.clear();
      previous = null;
    },
    tick(now) {
      if (!box.hidden) tick(now);
    },
  };
}
