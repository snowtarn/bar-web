// The moments the landing page's cards open some replays at: a hand-picked minute worth
// watching and a camera on it, as a share link names them (t=, cam=), rather than the game's
// start. The landing page also fetches that moment's files ahead.

import { parseTime } from "./link-time.mjs";

/** By replay id: t (a share link's time) and cam (x,z,distance[,yaw,pitch]). */
export const STARTS = {
  "75ac216bc2c4a6af50f14c30c1b1d017": { t: "16:58", cam: "3250,7684,3371,0.00,1.00" },
  daab256b1fdc4ef000050c5384ef17e9: { t: "21:07", cam: "6468,5165,4319,0.00,1.00" },
  cfb8156b7550d71db2ae3a8d3a416196: { t: "10:37", cam: "3157,2165,2844,-0.01,0.87" },
  "63d41e6b33ef9265cf994eabbce726bf": { t: "34:34", cam: "5116,5750,3663,0.00,1.00" },
  a403246bfb6b7c971a29204ced464531: { t: "13:48", cam: "10202,3760,15150,0.00,1.00" },
  "18f1266bc3e3a1872a6f84382e1ed20c": { t: "5:57", cam: "6297,3791,7580,0.00,1.00" },
};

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
