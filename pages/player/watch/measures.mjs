// The watch page's measured runs (measure=, see watch.mjs), read back by the browser tests.

import { InterfaceReader } from "../../../renderer/ts/scene/dist/index.js";
import { scaleReport } from "../ui/render-resolution.mjs";
import { pageDownloads } from "../viewer/about-snapshot.mjs";
import { modelSummary } from "../viewer/model-assets.mjs";
import { seconds, until } from "../viewer/waits.mjs";
import { firstUnit, measurePlayback } from "./playback-check.mjs";

// measure=1 and measure=playback; the test page adds the rest (tests/browser/pages/watch/measures.mjs).
export const pageMeasures = { withoutDrawing: measureWithoutDrawing, drawn: measureDrawn };

// ctx: {player, driving, rec, started, firstPictureMs, fetchFn, longTasks}
function measureWithoutDrawing(ctx, params) {
  if (params.get("measure") === "playback")
    return measurePlayback({ ...ctx, viewer: null }, params).finally(() => ctx.driving.stop());
  return measurePlayer(ctx, params);
}

function measureDrawn(ctx, params) {
  const measure = params.get("measure");
  if (measure === "playback")
    return measurePlayback({ ...ctx, firstPictureMs: ctx.firstFrameMs }, params);
  return measure === "1" ? measureAll(ctx, params) : { firstFrameMs: ctx.firstFrameMs };
}

export async function seekFromParams(player, viewer, params) {
  if (!params.has("seek")) return;
  const target = Number(params.get("seek"));
  await player.seek(target, performance.now());
  await until(() => viewer.units.frame >= target, 60_000);
}

const longTaskSummary = (tasks) => ({
  count: tasks.length,
  longestMs: Math.max(0, ...tasks),
  all: tasks.slice(0, 50),
});

export function watchLongTasks() {
  const tasks = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) tasks.push(Math.round(e.duration));
    }).observe({ type: "longtask", buffered: true });
  } catch {
    // not in every browser
  }
  return tasks;
}

function downloads() {
  const { bytes, requests } = pageDownloads(performance.getEntriesByType("resource"));
  return { bytes, requests };
}

async function pageMemory() {
  const heap = performance.memory
    ? {
        jsHeapUsed: performance.memory.usedJSHeapSize,
        jsHeapTotal: performance.memory.totalJSHeapSize,
      }
    : null;
  if (!crossOriginIsolated || !performance.measureUserAgentSpecificMemory)
    return { heap, crossOriginIsolated };
  try {
    const m = await performance.measureUserAgentSpecificMemory();
    const scopes = {};
    for (const b of m.breakdown)
      for (const a of b.attribution) {
        const scope = a.scope ?? "?";
        scopes[scope] = (scopes[scope] ?? 0) + b.bytes / Math.max(1, b.attribution.length);
      }
    return { heap, bytes: m.bytes, byScope: scopes, crossOriginIsolated };
  } catch (error) {
    return { heap, error: `${error}` };
  }
}

function decoderBytes(player) {
  return player.stats.decoder?.transferBytes ?? 0;
}

function frameTimes(viewer) {
  return {
    frameMs: viewer.frameTimes.summary(),
    cpuMs: viewer.cpuTimes.summary(),
    scale: scaleReport(viewer),
  };
}

export async function useInterface(ctx, params) {
  const { viewer, hud } = ctx;
  const allyTeam = Number(params.get("view") ?? 0);
  viewer.requestView(allyTeam);
  const viewShown = await until(
    () => viewer.viewAllyTeam === allyTeam && viewer.sight.gridActive,
    20_000,
  );
  const id = viewer.units.ids().find((u) => viewer.units.team(u) !== undefined);
  hud.select(id === undefined ? [] : [id]);
  const details = await until(() => viewer.details()?.unitId === id, 20_000);
  return { allyTeam, viewShown, selected: id ?? null, details: details ? viewer.details() : null };
}

async function measurePlayer(ctx, params) {
  const { player, driving, started, longTasks } = ctx;
  const firstFrameMs = Math.round(performance.now() - started);
  const reader = new InterfaceReader(player.buffer, 0);
  player.setPlayback(Number(params.get("speed") ?? 1), false, performance.now());
  reader.writeViewRequest(Number(params.get("view") ?? 0));
  await seconds(1);
  reader.requestDetails(player.buffer.byteLength > 0 ? firstUnit(reader) : 0xffffffff);
  await seconds(Number(params.get("play") ?? 10));
  const playing = { frame: player.frame, stats: { ...player.stats } };
  let seek = null;
  if (params.has("seek")) {
    const target = Number(params.get("seek"));
    const before = performance.now();
    const fromBytes = decoderBytes(player);
    await player.seek(target, performance.now());
    seek = {
      target,
      ms: Math.round(performance.now() - before),
      recordingBytes: decoderBytes(player) - fromBytes,
    };
    await seconds(Number(params.get("after") ?? 10));
  }
  driving.stop();
  return {
    draw: false,
    replay: player.manifest.replay,
    firstFrameMs,
    playing,
    seek,
    after: {
      frame: player.frame,
      stats: { ...player.stats },
      status: player.status(performance.now()),
    },
    afterFramesPerSecond: seek
      ? (player.frame - seek.target) / Number(params.get("after") ?? 10)
      : null,
    details: reader.readDetails(),
    downloads: { ...downloads(), decoderBytes: decoderBytes(player) },
    longTasks: longTaskSummary(longTasks),
  };
}

async function playbackCheck(viewer, player, speed) {
  viewer.setPlayback({ speed: 4, paused: false });
  await seconds(0.5);
  const from = player.frame;
  await seconds(2);
  const atSpeed4 = player.frame - from;
  viewer.setPlayback({ speed: 0, paused: true });
  await seconds(0.5);
  const pausedAt = player.frame;
  await seconds(1);
  const whilePaused = player.frame - pausedAt;
  viewer.setPlayback({ speed, paused: false });
  return { framesIn2sAtSpeed4: atSpeed4, framesIn1sPaused: whilePaused };
}

async function measureAll(ctx, params) {
  const { player, viewer } = ctx;
  player.setPlayback(Number(params.get("speed") ?? 1), false, performance.now());
  const firstDownload = { ...downloads(), decoderBytes: decoderBytes(player) };
  const ui = await useInterface(ctx, params);
  const playback = await playbackCheck(viewer, player, Number(params.get("speed") ?? 1));
  await seconds(Number(params.get("play") ?? 10));
  const playing = { frame: player.frame, units: viewer.units.count, ...frameTimes(viewer) };
  let seek = null;
  if (params.has("seek")) {
    const target = Number(params.get("seek"));
    const before = performance.now();
    const fetched = downloads();
    const fetchedByDecoder = decoderBytes(player);
    const requestsByDecoder = player.stats.decoder?.transfers ?? 0;
    await player.seek(target, performance.now());
    const drawn = await until(() => viewer.units.frame >= target, 60_000);
    const after = downloads();
    seek = {
      target,
      drawn,
      firstFrameMs: Math.round(performance.now() - before),
      recordingBytes: decoderBytes(player) - fetchedByDecoder,
      recordingRequests: (player.stats.decoder?.transfers ?? 0) - requestsByDecoder,
      pageBytes: after.bytes.recording - fetched.bytes.recording,
    };
    viewer.frameTimes.reset?.();
    await seconds(Number(params.get("after") ?? 10));
  }
  await viewer.modelsSettled();
  const result = {
    adapter: ctx.adapter,
    replay: player.manifest.replay,
    interfaceVersion: player.manifest.interfaceVersion,
    options: ctx.options,
    firstFrameMs: ctx.firstFrameMs,
    firstDownload,
    interface: ui,
    playback,
    playing,
    seek,
    after: { frame: player.frame, units: viewer.units.count, ...frameTimes(viewer) },
    downloads: { ...downloads(), decoderBytes: decoderBytes(player) },
    assets: ctx.assets.stats,
    map: ctx.map.error ? ctx.map : { ground: ctx.map.ground },
    player: { ...player.stats },
    longTasks: longTaskSummary(ctx.longTasks),
    memory: await pageMemory(),
    models: modelSummary(viewer),
    modelFailures: viewer.models?.loader.failed.slice(0, 20) ?? [],
    bc: viewer.supportsBc,
    gpuErrors: ctx.gpuErrors,
    profile: ctx.profile.get(),
  };
  if (seek && !seek.drawn) result.error = `frame ${seek.target} was not drawn`;
  if (!ui.viewShown) result.error = "the team view was not shown";
  return result;
}
