// measure=playback: plays at speed=N for play=S seconds from t=, and reports stalls
// (playback-timeline.mjs), the buffer's lead, decoder waits and the page's fetches. Times are ms since
// the epoch, as the worker's are.
//   view=A         ally team's view (view=none: not asked)
//   details=0      no unit details asked
//   sound=0        no sound track asked
//   tracksafter=S  seconds of play before the tracks are asked (default 10, as a viewer; 0: the worst case)
//   draw=1|0       with the renderer, or the player alone

import { FrameCopy, InterfaceReader } from "../../../renderer/ts/scene/dist/index.js";
import { seconds } from "../viewer/waits.mjs";
import { PlaybackTimeline } from "./playback-timeline.mjs";
import { sideFile } from "./transport.mjs";

// As a viewer: the tracks are turned on after the first seconds, not at the very start.
const TRACKS_AFTER = 10;

const epoch = (t = performance.now()) => Math.round(performance.timeOrigin + t);

export function firstUnit(reader) {
  const copy = new FrameCopy(reader.capacity);
  reader.readLatest(copy);
  return copy.unitCount > 0 ? (copy.words[0] ?? 0xffffffff) : 0xffffffff;
}

function askTracks(player, params) {
  const reader = new InterfaceReader(player.buffer, 0);
  if (params.get("view") !== "none") reader.writeViewRequest(Number(params.get("view") ?? 0));
  if (params.get("details") !== "0") reader.requestDetails(firstUnit(reader));
  if (params.get("sound") !== "0") player.wantSound(true);
}

function pageResources() {
  return performance.getEntriesByType("resource").map((e) => ({
    name: e.name,
    start: epoch(e.startTime),
    end: epoch(e.responseEnd),
    transferSize: e.transferSize,
  }));
}

function heldAhead(player) {
  const status = player.connection?.value ?? null;
  return {
    frame: player.frame,
    queued: player.stats.queued,
    ...(status ? { buffer: status } : {}),
  };
}

function watchPlayback(player, timeline, playing) {
  const state = { running: true };
  const look = () => {
    if (!state.running) return;
    const now = performance.now();
    timeline.look(epoch(now), player.frame, playing());
    timeline.sample(epoch(now), heldAhead(player));
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  return () => {
    state.running = false;
  };
}

export async function measurePlayback(ctx, params) {
  const { player, viewer, rec } = ctx;
  const speed = Number(params.get("speed") ?? 1);
  const playSeconds = Number(params.get("play") ?? 60);
  if (!viewer) {
    sideFile(rec, "stats.json", ctx.fetchFn);
    sideFile(rec, "cameras.json", ctx.fetchFn);
  }
  const tracksAfter = Number(params.get("tracksafter") ?? TRACKS_AFTER); // seconds of play before the tracks are asked for
  if (tracksAfter > 0) setTimeout(() => askTracks(player, params), tracksAfter * 1000);
  else askTracks(player, params);
  const timeline = new PlaybackTimeline({ lastFrame: player.lastFrame });
  const playing = () => (viewer ? !viewer.playback.paused : !player.paused);
  const stop = watchPlayback(player, timeline, playing);
  const startFrame = player.frame;
  const playFrom = epoch();
  if (viewer) viewer.setPlayback({ speed, paused: false });
  else player.setPlayback(speed, false, performance.now());
  await seconds(playSeconds);
  stop();
  const { stalls, samples } = timeline.finish(epoch());
  return {
    replay: player.manifest.replay.id,
    speed,
    playSeconds,
    draw: Boolean(viewer),
    pageStart: epoch(ctx.started),
    firstPictureMs: ctx.firstPictureMs,
    playFrom,
    startFrame,
    endFrame: player.frame,
    stalls,
    samples,
    waits: player.recentWaits,
    player: { ...player.stats, decoder: undefined },
    pageResources: pageResources(),
  };
}
