// How the landing page names things: engine offer, the "Source" link, lengths, ages and sides.
// Page and data addresses live in shared/page-addresses.mjs.

import { allowedOrNull } from "../shared/own-address.mjs";
import { siteEngines } from "../shared/site-engines.mjs";
import { clock } from "../ui/clock.mjs";

// Engine replays are offered only where the site names an engine build and an engine index.
export function engineOffered(site) {
  const named = (value) => typeof value === "string" && value !== "";
  return siteEngines(site).some((engine) => named(engine?.build)) && named(site?.engine?.index);
}

// The "Source" link from site.json, or null. Never fetched, so it adds no allowed origin.
export function sourceHref(site, here) {
  const origin = originOf(site?.source);
  return origin && allowedOrNull(site.source, here, { origins: [origin], what: "source" });
}

function originOf(value) {
  try {
    return typeof value === "string" ? new URL(value).origin : null;
  } catch {
    return null;
  }
}

// A count as the page writes it: 12,345.
export const number = (n) => n.toLocaleString("en");

export function duration(seconds) {
  return clock(seconds * 30);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// "5 min ago", "3 h ago", "2 days ago", or the date for anything older than a month.
export function ago(date, nowMs) {
  const ms = nowMs - Date.parse(date);
  if (!Number.isFinite(ms)) return "";
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))} min ago`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} h ago`;
  if (ms < 31 * DAY) {
    const days = Math.round(ms / DAY);
    return days === 1 ? "yesterday" : `${days} days ago`;
  }
  return date.slice(0, 10);
}

// `all` is what the "+N" shows.
export function sidesOf(teams, perSide = 3) {
  return teams.map((names) => ({
    names: names.slice(0, perSide),
    all: names,
    more: Math.max(0, names.length - perSide),
  }));
}
