// What a skirmish tells the usage statistics: coarse values from closed lists, never a name.

import { track } from "../../usage/track.mjs";
import { MAPS } from "./maps.mjs";
import { roomTag } from "./room-tag.mjs";
import { shapeOf } from "./team-names.mjs";
import { OPPONENTS } from "./teams.mjs";

const ENGINE_BUILD = /\/engine\/([a-z0-9][a-z0-9._-]{0,31})\//;

function aiKey({ ai, profile }) {
  return OPPONENTS.find((o) => o.ai === ai && o.profile === profile)?.key ?? "other";
}

export function aiOf(ais) {
  const keys = new Set(ais.map(aiKey));
  return keys.size === 1 ? [...keys][0] : "mixed";
}

export function buildOf(manifestUrl) {
  return ENGINE_BUILD.exec(String(manifestUrl))?.[1];
}

const mapKey = (name) => MAPS.find((m) => m.name === name)?.key ?? "other";

function setupFields(setup) {
  return {
    mode: "local",
    map: mapKey(setup.map.name),
    side: setup.faction.toLowerCase(),
    ai: aiOf(setup.ais),
    shape: shapeOf(setup),
    ...(setup.scenario && { scenario: setup.scenario.id }),
  };
}

// ai is "none" for a room's game.
const netFields = (net) => ({ mode: "online", ai: net.ai?.toLowerCase() ?? "none" });

export function startFields({ setup, net, arch }, manifestUrl) {
  return { ...(net ? netFields(net) : setupFields(setup)), arch, build: buildOf(manifestUrl) };
}

// 30 frames a second.
export const gameSeconds = (frame) => Math.floor(Math.max(0, frame) / 30);

export const endFields = (result, frame) => ({
  result: result === "host-ended" ? "ended" : result,
  seconds: gameSeconds(frame),
});

// Rounded down to 64 MiB, to stay coarse.
export const memoryMb = (bytes) => Math.floor(bytes / 2 ** 26) * 64;

export const progressFields = (frame, desync, memoryBytes) => ({
  seconds: gameSeconds(frame),
  desync,
  ...(memoryBytes > 0 && { memory_mb: memoryMb(memoryBytes) }),
});

export function kindOf({ net, hosted }) {
  if (hosted) return { kind: "room_game", roomId: hosted.roomId };
  if (net?.byLink) return { kind: "room_game", roomId: net.room };
  return { kind: net ? "online_game" : "skirmish", roomId: null };
}

// A room's id is sent only as its tag.
export async function trackKind({ kind, roomId }, tag = roomTag) {
  track("page_kind", { kind, ...(roomId && { room: await tag(roomId) }) });
}

export function trackStart(game, manifestUrl) {
  track("skirmish_start", startFields(game, manifestUrl));
}

const MB = 1_000_000;

// The load's time, its parts (load-timeline.mjs) and its bytes in whole megabytes.
export function loadedFields(ms, spans, { received, reused } = {}) {
  return {
    ms,
    ...spans,
    ...(received !== undefined && { mb: Math.round(received / MB) }),
    ...(reused !== undefined && { stored_mb: Math.round(reused / MB) }),
  };
}

export function trackLoaded(ms, spans = {}, bytes = undefined) {
  track("skirmish_loaded", loadedFields(ms, spans, bytes));
}

export function trackEnd(result, frame) {
  track("skirmish_end", endFields(result, frame));
}

export function trackProgress(frame, desync, memoryBytes) {
  track("skirmish_progress", progressFields(frame, desync, memoryBytes));
}
