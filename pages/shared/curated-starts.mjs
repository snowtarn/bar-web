// The moments the landing page's cards open some replays at: a hand-picked minute worth
// watching and a camera on it, as a share link names them (t=, cam=), rather than the game's
// start. The landing page also fetches that moment's files ahead.

import { parseTime } from "./link-time.mjs";

/** By replay id: t (a share link's time) and cam (x,z,distance[,yaw,pitch]). */
export const STARTS = {};

export const startOf = (id, starts = STARTS) => starts[id] ?? null;

/** The watch page's address `href` for replay `id`, opening at its start if it has one. */
export function withStart(href, id, starts = STARTS) {
  const start = startOf(id, starts);
  if (!start) return href;
  const url = new URL(href);
  url.searchParams.set("t", start.t);
  if (start.cam) url.searchParams.set("cam", start.cam);
  return url.href;
}

/** The frame replay `id` opens at; null: its first. */
export const startFrame = (id, starts = STARTS) => parseTime(startOf(id, starts)?.t ?? null);
