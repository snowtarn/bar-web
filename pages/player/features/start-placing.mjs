// Start placing feature: before the game a click in the player's box places the commander, as a
// click on BAR's map does, and Ready starts the game. Ready without a placed start lets BAR guess
// a spot. In a start draft the card says whose turn it is and clicks wait for the player's own.

import { element } from "../../ui/dom.mjs";
import { canvasPoint, groundUnder, isClick } from "./ground.mjs";
import { feature } from "./manifest.mjs";
import { screenPointAnywhere, screenPolygon } from "./screen-point.mjs";
import {
  boxRing,
  boxView,
  insideBox,
  myStart,
  NOT_YET_HINT,
  outsideHint,
  ownBox,
  Phase,
  panelWords,
  phaseOf,
} from "./start-placing-model.mjs";

const LEFT_BUTTON = 0;
const RING_STEP = 256; // elmos between the points of a box's outline
const VIEW_MARGIN = 1.5; // the camera shows the box with a margin
const HINT_MS = 2500;
const START_RADIUS = 9; // CSS pixels of the placed commander's mark
const WHITE = "255, 255, 255";

const rgb = (colour) => (colour ?? [1, 1, 1]).map((c) => Math.round(c * 255)).join(", ");

function layerOver(canvas) {
  const layer = element("canvas", { className: "start-layer" });
  Object.assign(layer.style, { position: "absolute", pointerEvents: "none", zIndex: 1 });
  canvas.after(layer);
  return layer;
}

// Returns the device pixel ratio.
function fitLayer(layer, canvas) {
  const ratio = devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (layer.width === width && layer.height === height) return ratio;
  Object.assign(layer.style, {
    left: `${canvas.offsetLeft}px`,
    top: `${canvas.offsetTop}px`,
    width: `${canvas.clientWidth}px`,
    height: `${canvas.clientHeight}px`,
  });
  layer.width = width;
  layer.height = height;
  return ratio;
}

// CSS pixels, following the ground; only the part in front of the camera, or null.
function screenRing(viewer, box, size) {
  const points = boxRing(box, RING_STEP).map(([x, z]) => [x, viewer.groundHeight(x, z), z]);
  return screenPolygon(viewer.viewProjection, points, size.width, size.height);
}

function strokeRing(context, points, { colour, fill, width }) {
  context.beginPath();
  for (const [i, [x, y]] of points.entries()) {
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = `rgba(${colour}, ${fill})`;
  context.fill();
  context.strokeStyle = `rgba(${colour}, ${width > 3 ? 1 : 0.55})`;
  context.lineWidth = width;
  context.stroke();
}

function drawStart(context, viewer, start, size) {
  const at = screenPointAnywhere(
    viewer.viewProjection,
    [start.x, viewer.groundHeight(start.x, start.z), start.z],
    size.width,
    size.height,
  );
  if (!at) return;
  context.beginPath();
  context.arc(at[0], at[1], START_RADIUS, 0, 2 * Math.PI);
  context.fillStyle = `rgb(${rgb(start.color)})`;
  context.fill();
  context.strokeStyle = `rgb(${WHITE})`;
  context.lineWidth = 2;
  context.stroke();
}

function draw(layer, viewer, canvas, answer) {
  const ratio = fitLayer(layer, canvas);
  const context = layer.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  if (!phaseOf(answer)) return;
  const size = { width: canvas.clientWidth, height: canvas.clientHeight };
  const own = ownBox(answer);
  for (const box of answer.boxes) {
    const points = screenRing(viewer, box, size);
    if (!points) continue;
    const style = box === own ? { fill: 0.12, width: 4 } : { fill: 0.05, width: 1.5 };
    strokeRing(context, points, { colour: rgb(box.color), ...style });
  }
  for (const start of answer.starts) drawStart(context, viewer, start, size);
}

function panelOf(onReady, touch) {
  const title = element("h2");
  const help = element("p");
  const hint = element("p", { className: "start-hint" });
  const button = element("button", { type: "button", className: "button primary" });
  button.addEventListener("click", onReady);
  const root = element("section", { className: "problem-card start-panel", hidden: true }, [
    title,
    help,
    hint,
    element("div", { className: "actions" }, [button]),
  ]);
  root.setAttribute("aria-label", "Place your commander");
  return {
    root,
    show(phase, turn) {
      const words = panelWords(phase, touch, turn);
      root.hidden = false;
      title.textContent = words.title;
      help.textContent = words.help;
      button.textContent = words.button;
      button.disabled = !words.enabled;
    },
    hide: () => (root.hidden = true),
    say(text) {
      hint.textContent = text;
    },
  };
}

function create({ viewer, canvas, root, gameData, host }) {
  const layer = layerOver(canvas);
  const sent = { placed: 0, outside: 0, ready: 0 };
  const read = () => host.part("start-boxes")?.report();
  let down = null;
  let shown = null; // phase
  let shownTurn = null;
  let focused = false;
  let hintTimer = null;
  const touch = globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;
  const panel = panelOf(() => ready(), touch);
  root.append(panel.root);

  function ready() {
    const answer = read();
    const phase = answer && phaseOf(answer);
    if (!phase || phase === Phase.Ready || phase === Phase.Waiting) return false;
    sent.ready++;
    gameData.query("ready").catch((e) => console.warn(`[start] ready: ${e.message}`));
    return true;
  }

  function hint(text) {
    panel.say(text);
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => panel.say(""), HINT_MS);
  }

  function place(answer, at) {
    const ground = groundUnder(viewer, at, {
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    });
    if (!ground) return;
    if (phaseOf(answer) === Phase.Waiting) return hint(NOT_YET_HINT);
    if (!insideBox(ownBox(answer), ground[0], ground[2])) {
      sent.outside++;
      return hint(outsideHint(touch));
    }
    sent.placed++;
    gameData
      .query(`place ${Math.round(ground[0])} ${Math.round(ground[2])}`)
      .catch((e) => console.warn(`[start] place: ${e.message}`));
  }

  function showBox(answer) {
    const box = ownBox(answer);
    if (focused || !box) return;
    focused = true;
    const { x, z, half } = boxView(box);
    viewer.focus(x, viewer.groundHeight(x, z), z, half * VIEW_MARGIN);
  }

  function frame() {
    const answer = read();
    if (answer) {
      const phase = phaseOf(answer);
      const turn = answer.draft?.turn ?? null;
      if (phase !== shown || turn !== shownTurn) {
        shown = phase;
        shownTurn = turn;
        if (phase) panel.show(phase, turn);
        else panel.hide();
      }
      showBox(answer);
      draw(layer, viewer, canvas, answer);
    }
    loop = requestAnimationFrame(frame);
  }
  let loop = requestAnimationFrame(frame);

  return {
    pointerDown(e) {
      const answer = read();
      const phase = answer && phaseOf(answer);
      if (e.button !== LEFT_BUTTON || !phase || phase === Phase.Ready) return false;
      down = canvasPoint(canvas, e);
      return true;
    },
    pointerUp(e) {
      const answer = read();
      const at = canvasPoint(canvas, e);
      if (down && answer && isClick(down, at)) place(answer, at);
      down = null;
    },
    pointerCancel() {
      down = null;
    },
    keyDown(e) {
      if (e.key !== "Enter") return false;
      return ready();
    },
    report: () => ({ phase: shown, ...sent, start: myStart(read() ?? { starts: [] }) ?? null }),
    stop() {
      cancelAnimationFrame(loop);
      clearTimeout(hintTimer);
      layer.remove();
      panel.root.remove();
    },
  };
}

export const startPlacing = feature({
  id: "start-placing",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["luaData"],
  parts: ["input", "panel", "overlay"],
  priority: 100,
  create,
});
