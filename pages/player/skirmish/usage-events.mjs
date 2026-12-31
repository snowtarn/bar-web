// What a skirmish tells the usage statistics: coarse values from closed lists, never a name.

import { buildOf } from "../../shared/engine-name.mjs";
import { track } from "../../usage/track.mjs";
import { MAPS } from "./maps.mjs";
import { roomTag } from "./room-tag.mjs";
import { shapeOf } from "./team-names.mjs";
import { OPPONENTS } from "./teams.mjs";

function aiKey({ ai, profile }) {
  return OPPONENTS.find((o) => o.ai === ai && o.profile === profile)?.key ?? "other";
}

export function aiOf(ais) {
  const keys = new Set(ais.map(aiKey));
  return keys.size === 1 ? [...keys][0] : "mixed";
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

// The load's time, its parts and use of a snapshot (load-timeline.mjs), and its bytes in whole
// megabytes: `ahead` those of `received` that came before the start was asked for (start-ahead.mjs).
export function loadedFields(ms, spans, { received, reused, ahead } = {}, snapshot = undefined) {
  return {
    ms,
    ...spans,
    ...(received !== undefined && { mb: Math.round(received / MB) }),
    ...(reused !== undefined && { stored_mb: Math.round(reused / MB) }),
    ...(snapshot && { snapshot }),
    ...(ahead !== undefined && { ahead_mb: Math.round(ahead / MB) }),
  };
}

export function trackLoaded(ms, spans = {}, bytes = undefined, snapshot = undefined) {
  track("skirmish_loaded", loadedFields(ms, spans, bytes, snapshot));
}

// The same of an engine replay or a battle watched live.
export function trackEngineLoaded(ms, spans, { received, reused } = {}) {
  track("engine_loaded", loadedFields(ms, spans, { received, reused }));
}

// `why`: game-failure.mjs wasm32Reason's.
export const trackWasm32Retry = (why) => track("wasm32_retry", { why });

// The map shown before the engine has loaded (early/early-run.mjs), and its giving way to the game.
export const trackEarlyMap = (now = performance.now()) =>
  track("skirmish_early_map", { ms: Math.round(now) });

export const trackHandedOver = (choice, now = performance.now()) =>
  track("skirmish_handed_over", { ms: Math.round(now), ...choice });

export function trackEnd(result, frame) {
  track("skirmish_end", endFields(result, frame));
}

export function trackProgress(frame, desync, memoryBytes) {
  track("skirmish_progress", progressFields(frame, desync, memoryBytes));
}
