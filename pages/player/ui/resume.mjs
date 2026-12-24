// Coming back to a replay where it was left (resume-store.mjs keeps it).
// A link's time wins on a fresh open; on reload or back and forward the address may be stale,
// so the remembered place wins. View choices are kept through a hook their owner registers.

import { replayIdInPath } from "../../shared/replay-id.mjs";
import { ResumeStore } from "./resume-store.mjs";
import { readLink } from "./share-link.mjs";

// A live game (skirmish=1) is not resumed.
export function replayKey(params, pathname = globalThis.location?.pathname ?? "") {
  if (params.get("skirmish") === "1") return null;
  const replay = replayIdInPath(pathname) ?? params.get("replay");
  return replay ? `replay:${replay}` : null;
}

// Elmos: one left at the closest zoom showed a returning visitor bare ground.
export const RESUME_DISTANCE = 600;

export function navigationType(perf = globalThis.performance) {
  return perf?.getEntriesByType?.("navigation")?.[0]?.type ?? "navigate";
}

// A remembered start is paused. `via` is for the usage statistics' seek.
export function startPoint(link, remembered, navigation) {
  const returning = navigation === "reload" || navigation === "back_forward";
  if (remembered && (link.frame === null || returning))
    return {
      frame: remembered.frame,
      camera: comfortable(remembered.camera),
      view: remembered.view ?? null,
      paused: true,
      via: "resume",
    };
  const via = link.frame === null ? null : "link";
  return { frame: link.frame, camera: link.camera, view: null, paused: false, via };
}

function comfortable(camera) {
  if (!camera) return null;
  return { ...camera, distance: Math.max(camera.distance, RESUME_DISTANCE) };
}

// `moment`: where the page itself reloaded, to go on as if nothing had happened (moment.mjs).
export function startFrom(params, { store = new ResumeStore(), moment = null } = {}) {
  if (moment) return { ...moment, via: "auto" };
  const key = replayKey(params);
  return startPoint(readLink(params), key ? store.load(key) : null, navigationType());
}

// `place`: {frame, camera}, or null for nothing to come back to.
export function keepPlace(store, key, place, view) {
  if (place) store.save(key, { ...place, view });
  else store.forget(key);
}

export function wireResume(
  place,
  { params = new URLSearchParams(location.search), store = new ResumeStore(), moment = null } = {},
) {
  const key = replayKey(params);
  let hook = null;
  let pendingView = null;
  const save = () => {
    if (key) keepPlace(store, key, place(), hook?.capture() ?? null);
  };
  addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") save();
  });
  return {
    save,
    start() {
      const start = startFrom(params, { store, moment });
      if (hook && start.view) hook.restore(start.view);
      else pendingView = start.view;
      return start;
    },
    viewChoices(viewHook) {
      hook = viewHook;
      if (pendingView) hook.restore(pendingView);
      pendingView = null;
    },
  };
}
