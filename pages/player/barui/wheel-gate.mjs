// Wheel goes to LuaUI first, else the camera (engine: CMouseHandler::MouseWheel).
// The camera zooms speculatively until LuaUI answers, and a panel's take undoes that zoom.
// A gesture shares one verdict. No answer within waitMs means the camera's.

import { createWheelNotches } from "./wheel-notches.mjs";

export const GESTURE_GAP_MS = 250;
export const GESTURE_MOVE_PX = 8;
const WAIT_MS = 1000;

const far = ([x0, y0], [x1, y1]) => Math.hypot(x1 - x0, y1 - y0) > GESTURE_MOVE_PX;

export function createWheelGate({
  ask,
  zoom,
  unzoom,
  now = () => performance.now(),
  setTimeout = globalThis.setTimeout,
  waitMs = WAIT_MS,
}) {
  const notches = createWheelNotches();
  const counts = { asked: 0, panels: 0, camera: 0, unanswered: 0, undone: 0 };
  // verdict: "waiting", "panels" or "camera". zoomed: the factor zoomed by while waiting.
  let gesture = null;
  const fresh = (point, t) =>
    gesture === null || t - gesture.last > GESTURE_GAP_MS || far(gesture.at, point);
  const settle = (g, taken) => {
    if (taken === null) counts.unanswered++;
    g.verdict = taken ? "panels" : "camera";
    counts[g.verdict]++;
    if (g.verdict === "panels" && g.zoomed !== 1) {
      unzoom(g.zoomed);
      counts.undone++;
    }
    g.zoomed = 1;
  };
  const askFor = (g, point, turned) => {
    counts.asked++;
    const answer = ask(point, turned);
    if (answer === null) return settle(g, null);
    let settled = false;
    const once = (taken) => {
      if (settled) return;
      settled = true;
      settle(g, taken);
    };
    answer.then(once, () => once(null));
    setTimeout(() => once(null), waitMs);
  };
  return {
    wheel(point, deltaY, deltaMode = 0) {
      const t = now();
      if (fresh(point, t)) {
        gesture = { at: point, last: t, verdict: "waiting", zoomed: 1 };
        notches.start();
      }
      const g = gesture;
      g.last = t;
      const turned = notches.take(deltaY, deltaMode);
      if (g.verdict === "camera") zoom(deltaY);
      else if (g.verdict === "waiting") g.zoomed *= zoom(deltaY);
      if (turned !== 0) askFor(g, point, turned);
    },
    counts,
  };
}
