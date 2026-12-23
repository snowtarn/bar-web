// Start placing feature: before the game a click in the player's box places the commander, as a
// click on BAR's map does, and Ready starts the game. Ready without a placed start lets BAR guess
// a spot. In a start draft the card says whose turn it is and clicks wait for the player's own.

import { element } from "../../ui/dom.mjs";
import { buildingAt } from "../barui/build-menu.mjs";
import { focusClear } from "../viewer/clear-view.mjs";
import { canvasPoint, groundUnder, isClick } from "./ground.mjs";
import { feature } from "./manifest.mjs";
import { createScreenLayer } from "./screen-layer.mjs";
import { screenPointAnywhere, screenPolygon } from "./screen-point.mjs";
import {
  BUILD_LATER_HINT,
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
  whereToPlace,
} from "./start-placing-model.mjs";

const LEFT_BUTTON = 0;
const RING_STEP = 256; // elmos between the points of a box's outline
const VIEW_MARGIN = 1.5; // the camera shows the box with a margin
const HINT_MS = 2500;
const TURN_HINT = "Turn your phone sideways for more room";
const START_RADIUS = 13; // CSS pixels of the placed commander's mark
const START_EDGE = 3;
const WHITE = "255, 255, 255";
const DARK = "0, 0, 0";

const rgb = (colour) => (colour ?? [1, 1, 1]).map((c) => Math.round(c * 255)).join(", ");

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
  // a dark line around the white one, so the mark shows on any ground
  strokeEdge(context, `rgb(${DARK})`, START_EDGE * 2);
  strokeEdge(context, `rgb(${WHITE})`, START_EDGE);
}

function strokeEdge(context, colour, width) {
  context.strokeStyle = colour;
  context.lineWidth = width;
  context.stroke();
}

function drawStarts(context, viewer, canvas, answer) {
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
  const where = element("p", { className: "start-where" }); // in the help's stead on a phone
  // shown on a phone held upright (skirmish.css)
  const turn = element("p", { className: "start-turn", textContent: TURN_HINT });
  const hint = element("p", { className: "start-hint" });
  const button = element("button", { type: "button", className: "button primary" });
  button.addEventListener("click", onReady);
  const root = element("section", { className: "problem-card start-panel", hidden: true }, [
    element("div", {}, [title, help, where, turn, hint]),
    element("div", { className: "actions" }, [button]),
  ]);
  root.setAttribute("aria-label", "Place your commander");
  return {
    root,
    show(phase, turn, box) {
      const words = panelWords(phase, touch, turn);
      root.hidden = false;
      title.textContent = words.title;
      help.textContent = words.help;
      where.textContent = phase === Phase.Choosing ? whereToPlace(box, touch) : "";
      button.textContent = words.button;
      button.disabled = !words.enabled;
      button.classList.toggle("primary", !words.minor);
    },
    hide: () => (root.hidden = true),
    say(text) {
      hint.textContent = text;
    },
  };
}

function create({ viewer, canvas, root, gameData, host }) {
  const layer = createScreenLayer(viewer, canvas, "start-layer");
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
    focusClear(viewer, [x, viewer.groundHeight(x, z), z], half * VIEW_MARGIN);
  }

  function frame() {
    const answer = read();
    if (answer) {
      const phase = phaseOf(answer);
      const turn = answer.draft?.turn ?? null;
      if (phase !== shown || turn !== shownTurn) {
        shown = phase;
        shownTurn = turn;
        if (phase) panel.show(phase, turn, ownBox(answer));
        else panel.hide();
      }
      showBox(answer);
      if (phase) layer.draw((context) => drawStarts(context, viewer, canvas, answer));
      else layer.clear();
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
    // BAR's panels took the press. They show the build menu, but nothing can be built yet.
    pointerCancel() {
      const pictures = host.part("barui")?.pictures() ?? [];
      if (down && buildingAt(pictures, down)) hint(BUILD_LATER_HINT);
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
