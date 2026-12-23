// Share links: time, camera, graph, fog and followed player added to the page's address.
//   t=12:34 (or 1:02:05, or seconds)
//   cam=x,z,distance[,yaw,pitch]         world units (whole) and radians (two decimals); none: the whole map
//   fog=2                                by the team number shown ("Team 2")
//   follow=9                             the replay's player number

import { parseTime } from "../../shared/link-time.mjs";
import { clock } from "../../ui/clock.mjs";

export function parseCamera(text) {
  if (!text) return null;
  const parts = text.split(",").map(Number);
  if (parts.length < 3 || parts.length > 5 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x, z, distance, yaw, pitch] = parts;
  if (distance <= 0) return null;
  return {
    x,
    z,
    distance,
    ...(yaw === undefined ? {} : { yaw }),
    ...(pitch === undefined ? {} : { pitch }),
  };
}

export function formatCamera({ x, z, distance, yaw, pitch }) {
  const angles = yaw === undefined ? [] : [yaw.toFixed(2), (pitch ?? 1).toFixed(2)];
  return [Math.round(x), Math.round(z), Math.round(distance), ...angles].join(",");
}

export function readLink(params) {
  return {
    frame: parseTime(params.get("t")),
    camera: parseCamera(params.get("cam")),
    graph: /^[a-z]+$/.test(params.get("graph") ?? "") ? params.get("graph") : null,
    fog: wholeNumber(params.get("fog"), 1),
    follow: wholeNumber(params.get("follow"), 0),
  };
}

function wholeNumber(text, least) {
  if (!/^\d{1,3}$/.test(text ?? "")) return null;
  const n = Number(text);
  return n >= least ? n : null;
}

function setOrDrop(params, name, value) {
  if (value === null || value === undefined) params.delete(name);
  else params.set(name, String(value));
}

export function linkTo(href, { frame, camera, graph = null, fog = null, follow = null }) {
  const url = new URL(href);
  url.searchParams.set("t", clock(frame));
  setOrDrop(url.searchParams, "cam", camera ? formatCamera(camera) : null);
  if (graph) url.searchParams.set("graph", graph);
  setOrDrop(url.searchParams, "fog", fog);
  setOrDrop(url.searchParams, "follow", follow);
  return url.href;
}
