// Feature that draws BAR's admitted 2D panels over the game and feeds them the pointer.
// Panels run in LuaUI. Presses and wheel turns go to LuaUI first, the world only gets what no panel took.

import { TargetKind } from "../../../renderer/ts/scene/dist/index.js";
import { canvasPoint } from "../features/ground.mjs";
import { feature } from "../features/manifest.mjs";
import { targetUnder } from "../features/orders.mjs";
import { createAnswers } from "./answers.mjs";
import { createChatField } from "./chat-field.mjs";
import { createChatTyping } from "./chat-typing.mjs";
import { boundsHold, boundsOf, flatten, parseDrawList, textRuns } from "./draw-list.mjs";
import { FOLLOW_START, step } from "./follow-command.mjs";
import { createLatestMove } from "./latest-move.mjs";
import { createPainter } from "./painter.mjs";
import { guardProblems, parseStats, statsLines } from "./panel-stats.mjs";
import { createUiAssets } from "./ui-assets.mjs";
import { createWheelGate } from "./wheel-gate.mjs";

// Every command the GUI holds for a click. Instant commands such as stop are never held.
export const followsCommand = (id) => id !== 0;

// Not during a drag: a press on a grid picture is the world's drag until LuaUI answers.
export const followsNow = (orders, modeState) =>
  typeof orders?.choose === "function" && modeState?.kind !== "drag";

const POLL_MS = 2;

export const luaButton = (button) => button + 1;

// LuaUI's view pixels have y up from the bottom.
export const viewPoint = ([x, y], height) => [Math.round(x), Math.round(height - y)];

const HOVERED = { [TargetKind.Unit]: "unit", [TargetKind.Feature]: "feature" };

// Carries what the page drew under the pointer, since LuaUI's TraceScreenRay answers with it.
export function moveLine([x, y], target) {
  const words = ["move", x, y];
  if (HOVERED[target?.kind]) words.push(HOVERED[target.kind], target.id);
  if (target?.ground) words.push("ground", ...target.ground.map((v) => v.toFixed(1)));
  return words.join(" ");
}

// Rects in CSS pixels: [left, top, right, bottom].
export function picturesOf(ops, height) {
  const shapes = ops.filter((op) => op.kind === "tri" && op.texture);
  return shapes.map((op) => {
    const [x0, y0, x1, y1] = boundsOf(op);
    return { texture: op.texture, rect: [x0, height - y1, x1, height - y0], panel: op.panel };
  });
}

// Whether a picture lies at a point in CSS pixels.
export function pictureAt(ops, height, [x, y]) {
  return ops.some((op) => op.kind === "tri" && op.texture && boundsHold(op, x, height - y));
}

// `at` is the middle of the first letters, in CSS pixels.
export function labelsOf(ops, height) {
  return ops
    .filter((op) => op.kind === "text")
    .map((op) => ({
      text: textRuns(op.bytes)
        .map((r) => r.text)
        .join(""),
      at: [op.x + op.size * 0.5, height - op.y - op.size * 0.3],
      size: op.size,
      panel: op.panel,
    }));
}

function overlayOf(canvas) {
  const overlay = document.createElement("canvas");
  overlay.className = "barui-overlay";
  Object.assign(overlay.style, { position: "absolute", pointerEvents: "none", zIndex: 1 });
  canvas.after(overlay);
  return overlay;
}

function placeOverlay(overlay, canvas, height) {
  const ratio = devicePixelRatio || 1;
  Object.assign(overlay.style, {
    left: `${canvas.offsetLeft}px`,
    top: `${canvas.offsetTop}px`,
    width: `${canvas.clientWidth}px`,
    height: `${height}px`,
  });
  overlay.width = Math.round(canvas.clientWidth * ratio);
  overlay.height = Math.round(height * ratio);
}

function statsBox(canvas) {
  const box = document.createElement("pre");
  box.className = "barui-stats";
  Object.assign(box.style, {
    position: "absolute",
    right: "8px",
    top: "8px", // the range strip is at the bottom right
    margin: 0,
    padding: "4px 6px",
    font: "11px/1.3 ui-monospace, monospace",
    color: "#dde",
    background: "#000a",
    pointerEvents: "none",
    zIndex: 2,
  });
  canvas.after(box);
  return box;
}

function problemWarner() {
  const told = new Set();
  return (problems) => {
    for (const problem of problems)
      if (!told.has(problem.replace(/\d+/g, "#"))) {
        told.add(problem.replace(/\d+/g, "#"));
        console.warn(`[barui guard] ${problem}`);
      }
  };
}

function create({
  viewer,
  channel,
  canvas,
  ui,
  read,
  host,
  mode,
  showStats = false,
  onMusic,
  onViewedTeam,
  onPause,
  onServerFrame,
  onGameOver,
  inset = null,
}) {
  // The replay's transport bar sits below the panels' view, not over their lowest rows.
  const viewHeight = () => Math.max(1, canvas.clientHeight - (inset?.bottom() ?? 0));
  const overlay = overlayOf(canvas);
  const box = showStats ? statsBox(canvas) : null;
  let dirty = true;
  const painter = createPainter(
    overlay,
    createUiAssets(read, () => (dirty = true)),
  );
  const state = { parsed: null, ops: [], status: null, stats: parseStats("") };
  const report = { lists: 0, listBytes: 0, listBytesMax: 0, ops: 0, inputLines: 0, dropped: 0 };
  Object.assign(report, { readMs: 0, paints: 0, paintMs: 0 });
  report.moveMs = 0;
  const warn = problemWarner();
  const send = (...lines) => {
    const went = channel.uiInput(lines);
    if (went) report.inputLines += lines.length;
    else report.dropped += lines.length;
    return went;
  };
  const moves = createLatestMove({
    send,
    written: () => channel.status().written,
    applied: () => channel.status().applied,
  });
  // Null when the line did not go. It carries the pointer's place, so a waiting move is dropped.
  const answers = createAnswers();
  const ask = (line) => {
    const { number, answer } = answers.ask();
    moves.drop();
    if (send(`${line} ${number}`)) {
      awaitAnswer();
      return answer;
    }
    answers.forget(number);
    return null;
  };
  const sendView = () => {
    placeOverlay(overlay, canvas, viewHeight());
    send(`view ${canvas.clientWidth} ${viewHeight()}`);
    dirty = true;
  };
  const resizing = new ResizeObserver(sendView);
  resizing.observe(canvas);
  const unwatchInset = inset?.watch(sendView);
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return viewPoint([e.clientX - r.left, e.clientY - r.top], viewHeight());
  };

  const takeList = (bytes) => {
    const started = performance.now();
    state.parsed = parseDrawList(bytes, state.parsed);
    send(`seen ${state.parsed.number}`); // lets the next lists refer to its definitions
    if (state.parsed.missing.length)
      warn([`the draw list lacks ${state.parsed.missing.join(" ")}`]);
    state.ops = flatten(state.parsed);
    Object.assign(report, {
      lists: report.lists + 1,
      listBytes: bytes.length,
      listBytesMax: Math.max(report.listBytesMax, bytes.length),
      ops: state.ops.length,
      readMs: report.readMs + performance.now() - started,
    });
    dirty = true;
  };
  const chatTyping = createChatTyping(viewer);
  const chatField = createChatField(canvas.ownerDocument, send);
  const takeStats = (text) => {
    state.stats = parseStats(text);
    chatTyping.set(state.stats.typing);
    chatField.set(state.stats.typing);
    if (state.stats.music) onMusic?.(state.stats.music);
    if (state.stats.viewedTeam !== null) onViewedTeam?.(state.stats.viewedTeam);
    if (state.stats.pause) onPause?.(state.stats.pause);
    if (state.stats.serverFrame !== null) onServerFrame?.(state.stats.serverFrame);
    if (state.stats.gameOver) onGameOver?.();
    warn(guardProblems(state.stats));
    if (box) box.textContent = statsLines(state.stats).join("\n");
  };
  let follow = FOLLOW_START;
  const followCommand = () => {
    const orders = host?.part("orders");
    if (!followsNow(orders, mode?.state)) return;
    const active = state.status.activeCommand;
    const next = step(follow, active, orders.chosenCommand(), followsCommand);
    follow = next.state;
    if (next.action === "choose") orders.choose(active);
    else if (next.action === "cancel") send("cancel");
    else if (next.action === "drop") orders.drop();
  };
  let frame = 0;
  const readChannel = () => {
    const read = ui.read();
    if (!read) return;
    state.status = read.status;
    answers.take(read.stats);
    if (read.list) takeList(read.list);
    takeStats(read.stats);
    followCommand();
  };
  // Poll faster than once a frame while an answer is awaited.
  let polling = 0;
  const poll = () => {
    polling = 0;
    readChannel();
    if (answers.waiting() > 0) polling = setTimeout(poll, POLL_MS);
  };
  const awaitAnswer = () => {
    if (polling === 0) polling = setTimeout(poll, POLL_MS);
  };
  const tick = () => {
    moves.flush();
    readChannel();
    if (dirty && state.parsed) {
      const started = performance.now();
      painter.draw(
        state.ops,
        { width: state.parsed.width, height: state.parsed.height },
        state.parsed.fonts,
      );
      report.paints++;
      report.paintMs += performance.now() - started;
      dirty = false;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  // Every move counts, since BAR's info panel shows the unit under the pointer.
  const viewport = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const hover = (e) => {
    const started = performance.now();
    moves.offer(moveLine(at(e), targetUnder(viewer, canvasPoint(canvas, e), viewport())));
    report.moveMs += performance.now() - started;
  };
  const leave = () => {
    moves.drop();
    send("leave");
  };
  // A lifted finger leaves too, but the window has no pointer to lose then.
  const leaveWindow = (e) => {
    if (e.pointerType === "mouse") send("offscreen");
  };
  const page = canvas.ownerDocument.documentElement;
  // Captured before the camera's own wheel listener, and kept from it.
  const wheels = createWheelGate({
    ask: (point, turned) => ask(`wheel ${point[0]} ${point[1]} ${turned}`),
    zoom: (deltaY) => viewer.wheelZoom(deltaY),
    unzoom: (factor) => viewer.unzoom(factor),
  });
  const wheel = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    wheels.wheel(at(e), e.deltaY, e.deltaMode);
  };
  canvas.addEventListener("pointermove", hover);
  canvas.addEventListener("pointerleave", leave);
  page.addEventListener("pointerleave", leaveWindow);
  canvas.addEventListener("wheel", wheel, { capture: true, passive: false });
  sendView();

  let pressed = null;
  return {
    askPress(e) {
      const point = at(e);
      const answer = ask(`press ${point[0]} ${point[1]} ${luaButton(e.button)}`);
      if (answer === null) return null;
      pressed = luaButton(e.button);
      return answer.then((taken) => {
        if (taken) viewer.releaseCameraDrag();
        return taken;
      });
    },
    // Cancelled presses get a release too.
    endPress(e) {
      const point = at(e);
      if (pressed !== null) send(`release ${point[0]} ${point[1]} ${pressed}`);
      pressed = null;
    },
    covers: (at) => pictureAt(state.ops, viewHeight(), at),
    // For checks.
    pictures: () => picturesOf(state.ops, viewHeight()),
    labels: () => labelsOf(state.ops, viewHeight()),
    typing: () => chatTyping.typing(),
    report: () => ({
      ...report,
      moves: { ...moves.counts },
      wheel: { ...wheels.counts },
      uiStatus: state.status,
      panels: state.stats.panels,
      refused: state.stats.refused,
      profile: state.stats.profile,
      problems: guardProblems(state.stats),
      painter: painter.stats(),
    }),
    stop() {
      chatTyping.set(false);
      chatField.stop();
      cancelAnimationFrame(frame);
      clearTimeout(polling);
      resizing.disconnect();
      unwatchInset?.();
      canvas.removeEventListener("pointermove", hover);
      canvas.removeEventListener("pointerleave", leave);
      page.removeEventListener("pointerleave", leaveWindow);
      canvas.removeEventListener("wheel", wheel, { capture: true });
      overlay.remove();
      box?.remove();
    },
  };
}

export const barui = feature({
  id: "barui",
  modes: ["skirmish", "replay"],
  devices: ["desktop", "phone"],
  needs: ["uiPanels"],
  parts: ["input", "overlay"],
  priority: 30,
  create,
});
