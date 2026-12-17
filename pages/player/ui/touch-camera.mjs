// The camera and selection by touch; only touch pointers are taken, the mouse stays with the
// renderer and the HUD. A game passes `play` instead of the selection's handlers: the fingers then
// act as a mouse (skirmish/touch-play.mjs), and the camera keeps panning and pinching.

import { element } from "../../ui/dom.mjs";
import { Gestures } from "./gestures.mjs";

const DOUBLE_TAP_ZOOM = 0.5;

function viewportOf(canvas) {
  return { width: canvas.clientWidth, height: canvas.clientHeight };
}

function drawBox(box, from, to) {
  Object.assign(box.style, {
    left: `${Math.min(from[0], to[0])}px`,
    top: `${Math.min(from[1], to[1])}px`,
    width: `${Math.abs(to[0] - from[0])}px`,
    height: `${Math.abs(to[1] - from[1])}px`,
  });
  box.hidden = false;
}

const PLAY = {
  tap: (play, e) => play.tap(e.at),
  secondtap: (play) => play.secondTap(),
  doubletap: (play, e) => play.rightClick(e.at),
  hold: (play, e) => play.leftDown(e.at),
  box: (play, e) => play.leftMove(e.to),
  boxend: (play, e) => play.leftUp(e.to),
  boxcancel: (play) => play.cancel(),
  rdrag: (play, e) => play.rightMove(e.from, e.to),
  rdragend: (play, e) => play.rightUp(e.to),
  rdragcancel: (play) => play.cancel(),
};

function actOn(event, ctx) {
  const { canvas, viewer, touch, box, handlers } = ctx;
  if (handlers.play && PLAY[event.type]) return PLAY[event.type](handlers.play, event);
  const view = viewportOf(canvas);
  const dpr = viewer.pixelRatio; // the render scale
  if (event.type !== "tap") handlers.onGesture?.(event);
  if (event.type === "secondtap" || event.type === "hold") return;
  switch (event.type) {
    case "pan":
      touch.pan(event.from, event.to, view);
      break;
    case "panend":
      touch.fling(event.at, event.velocity, view);
      break;
    case "pinch":
      touch.pinch(event, view);
      break;
    case "doubletap":
      touch.zoomAt(event.at, DOUBLE_TAP_ZOOM, view);
      break;
    case "tap":
      handlers.onTap?.(viewer.pick(event.at[0] * dpr, event.at[1] * dpr), event.at);
      return;
    case "box":
      drawBox(box, event.from, event.to);
      return;
    case "boxend": {
      box.hidden = true;
      const [a, b] = [event.from, event.to];
      handlers.onBox?.(viewer.pickBox([a[0] * dpr, a[1] * dpr, b[0] * dpr, b[1] * dpr]));
      return;
    }
    case "boxcancel":
      box.hidden = true;
      return;
  }
  viewer.cameraMoved();
}

// Returns stop().
function runInertia(touch, viewer) {
  let last = performance.now();
  let frame = 0;
  const step = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (touch.update(dt)) viewer.cameraMoved();
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

export function wireTouchCamera(canvas, { viewer, touch, ...handlers }) {
  const gestures = new Gestures(handlers.play ? { secondDrag: "right" } : {});
  const box = element("div", { id: "touch-box", hidden: true });
  document.body.append(box);
  const ctx = { canvas, viewer, touch, box, handlers };
  const listening = new AbortController();
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const act = (events) => {
    for (const event of events) actOn(event, ctx);
  };
  let holding = 0; // a finger held still, play only
  const stopHolding = () => clearTimeout(holding);
  const startHolding = () => {
    stopHolding();
    if (handlers.play) holding = setTimeout(() => act(gestures.hold()), gestures.options.holdMs);
  };
  const feed = (kind) => (e) => {
    if (e.pointerType !== "touch") return;
    e.preventDefault();
    if (kind === "down") canvas.setPointerCapture(e.pointerId);
    if (kind === "up" || kind === "cancel") stopHolding();
    const [x, y] = at(e);
    act(
      kind === "cancel"
        ? gestures.cancel(e.pointerId)
        : gestures[kind](e.pointerId, x, y, e.timeStamp),
    );
    if (kind === "down") startHolding();
  };
  const { signal } = listening;
  for (const [type, kind] of [
    ["pointerdown", "down"],
    ["pointermove", "move"],
    ["pointerup", "up"],
    ["pointercancel", "cancel"],
  ])
    canvas.addEventListener(type, feed(kind), { signal });
  const stopInertia = runInertia(touch, viewer);
  return {
    gestures,
    stop() {
      listening.abort();
      stopHolding();
      stopInertia();
      box.remove();
    },
  };
}
