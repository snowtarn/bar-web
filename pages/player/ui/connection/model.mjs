// What the interface says of the connection, from the playback buffer's status
// (renderer buffer-status.ts). No DOM here: mark.mjs and view.mjs draw it.

import { clock } from "../../../ui/clock.mjs";

const SPEED = (s) => `${s}×`;
const mbit = (v) => (v === null || v === undefined ? "?" : v.toFixed(1));
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

export function healthy(status) {
  return status === null || (!status.holding && status.state === "playing");
}

export function markText(status) {
  if (healthy(status)) return null;
  if (status.state === "offline") return "offline, retrying";
  if (status.state === "retrying") return "connection lost, retrying";
  if (status.holding) {
    const wait = status.waitSeconds;
    return wait === null || wait === undefined || wait <= 0 ? "buffering" : `buffering, ${wait} s`;
  }
  if (status.state === "too-slow")
    return `connection too slow for ${SPEED(status.speed)}: ${mbit(status.throughputMbit)} of ${mbit(status.needMbit)} Mbit/s`;
  return null;
}

export function lowerSpeed(status) {
  if (status === null || status.sustainableSpeed === null) return null;
  const slow = status.state === "too-slow" || (status.holding && status.state !== "starting");
  return slow && status.sustainableSpeed < status.speed ? status.sustainableSpeed : null;
}

// In percent of the line.
export function heldSegments(ranges, first, last) {
  const span = Math.max(1, last - first);
  const at = (frame) => Math.min(100, Math.max(0, ((frame - first) / span) * 100));
  return ranges
    .map(([a, b]) => ({ left: at(a), width: at(b + 1) - at(a) }))
    .filter((s) => s.width > 0);
}

const STATE_WORDS = {
  starting: "starting",
  playing: "playing",
  buffering: "buffering",
  retrying: "retrying a request",
  "too-slow": "playing; the link is slower than the stream",
  offline: "offline",
};

export function detailRows(status) {
  if (status === null) return [["State", "not known yet"]];
  const s = status;
  return [
    ["State", `${STATE_WORDS[s.state] ?? s.state}${s.holding ? " (playback held)" : ""}`],
    [
      "Link, measured",
      s.throughputMbit === null ? "measuring" : `${mbit(s.throughputMbit)} Mbit/s`,
    ],
    ["Round trip", s.latencyMs === null ? "measuring" : `${s.latencyMs} ms`],
    ["Stream needs here", `${mbit(s.needMbit)} Mbit/s at ${SPEED(s.speed)}`],
    [
      "Heaviest ahead",
      s.heaviest ? `${mbit(s.heaviest.mbit)} Mbit/s at 1× (${clock(s.heaviest.frame)})` : "-",
    ],
    ["Keeps up with", s.sustainableSpeed === null ? "-" : `up to ${SPEED(s.sustainableSpeed)}`],
    [
      "Held ahead",
      `${Math.round(s.aheadSeconds)} s · ${(s.bytesHeld / 1e6).toFixed(1)} of ${mb(s.budgetBytes)}`,
    ],
    ["Requests under way", String(s.inFlight)],
    ["Downloaded", mb(s.bytesDownloaded)],
    ["Rebuffers, retries", `${s.rebuffers}, ${s.retries}`],
    ["Last error", s.lastError ?? "none"],
  ];
}
