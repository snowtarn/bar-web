// A recorded replay drawn by the renderer with no engine: the stream player
// (renderer/ts/stream, its decoder in a worker) fills a render interface block
// in an ordinary ArrayBuffer from the recording's files on the server, and the
// renderer reads it with its own reader. (The page with the viewer's interface
// is pages/player/watch/.) Two modes:
//   play (default): start, play `play=S` seconds, seek to frame `seek=F`
//     (measuring the time until that frame is drawn and the bytes fetched),
//     play `after=S` seconds more; report frame rates, fetches, memory.
//   views=1: for each frame of `frames=a,b,...`, draw the conformance camera
//     path from the recording and from the engine's block at that frame
//     (`dumps=URL`: NAME-F.block.gz made by `replay dump`) and
//     compare the pictures.
// Parameters: rec=URL (the recording's directory), content=URL (the game's
// files, BAR's layout), smf=URL (the map file, for its minimap), speed=N,
// models=0, shots=0, features=0, fit=units (after the seek, look at the units).

import { fetchGunzipped } from "../../../../pages/player/data/gzip.mjs";
import { createViewer } from "../../../../pages/player/viewer/create-viewer.mjs";
import { minimapTexture } from "../../../../pages/player/viewer/minimap.mjs";
import { modelAssets, modelSummary } from "../../../../pages/player/viewer/model-assets.mjs";
import { gameFiles } from "../../../../pages/player/viewer/package-files.mjs";
import { nextFrame, seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import { decodeBc1, readSmf } from "../../../../renderer/ts/assets/dist/index.js";
import { InterfaceReader } from "../../../../renderer/ts/scene/dist/index.js";
import { openInWorker } from "../../../../renderer/ts/stream/dist/index.js";
import { CAMERA_PATH } from "../conformance/camera-path.mjs";
import { compareImages, withinTolerance } from "../conformance/compare.mjs";
import { look } from "../conformance/conformance.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";

const SECOND = 30;
const SETTLE_FRAMES = 40; // animation frames before a picture: interpolation has reached the frame
const SEEK_TIMEOUT_MS = 60_000;

async function frames(n) {
  for (let i = 0; i < n; i++) await nextFrame();
}

// Bytes the page has fetched (as transferred) from resources under `prefix`.
function transferred(prefix) {
  const entries = performance.getEntriesByType("resource").filter((e) => e.name.includes(prefix));
  return {
    requests: entries.length,
    transferBytes: entries.reduce((n, e) => n + (e.transferSize || 0), 0),
    encodedBytes: entries.reduce((n, e) => n + (e.encodedBodySize || 0), 0),
    decodedBytes: entries.reduce((n, e) => n + (e.decodedBodySize || 0), 0),
  };
}

// The page's memory: the browser's measurement where it offers one (needs
// cross-origin isolation), else Chrome's JavaScript heap figures.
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
    return {
      heap,
      bytes: m.bytes,
      breakdown: m.breakdown
        .filter((b) => b.bytes > 1 << 20)
        .map((b) => ({ bytes: b.bytes, types: b.types })),
    };
  } catch (error) {
    return { heap, error: `${error}` };
  }
}

// The viewer drawing `reader`, with the map's minimap and the game's models.
async function viewerFor(canvas, reader, params, game) {
  const session = await createViewer(canvas, reader);
  const { viewer } = session;
  viewer.showShots = params.get("shots") !== "0";
  viewer.showFeatures = params.get("features") !== "0";
  const smf = params.get("smf");
  if (smf) {
    const response = await fetch(smf);
    if (!response.ok) throw new Error(`${smf}: HTTP ${response.status}`);
    const map = readSmf(new Uint8Array(await response.arrayBuffer()));
    viewer.setMapTexture(minimapTexture(map.minimap, viewer.supportsBc, decodeBc1));
  }
  if (params.get("models") !== "0") {
    const read = await gameFiles(params.get("content") ?? "/content", game);
    viewer.enableModels(modelAssets(read, { bc: viewer.supportsBc }));
  }
  return session;
}

function hud(text) {
  const element = document.querySelector("#hud");
  if (element) element.textContent = text;
}

// Drives the player from animation frames, with the page's buttons.
function drive(player) {
  const state = { running: true, ticks: 0 };
  const loop = () => {
    if (!state.running) return;
    player.tick(performance.now());
    state.ticks++;
    const minutes = Math.floor(player.frame / SECOND / 60);
    const secs = Math.floor(player.frame / SECOND) % 60;
    const fetched = transferred("/recording");
    hud(
      `${minutes}:${String(secs).padStart(2, "0")}  frame ${player.frame}  x${player.speed}${player.paused ? " paused" : ""}\n` +
        `${fetched.requests} requests, ${(fetched.transferBytes / 1e6).toFixed(1)} MB`,
    );
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const now = () => performance.now();
  const on = (name, f) => document.querySelector(`[data-${name}]`)?.addEventListener("click", f);
  on("pause", () => player.setPlayback(player.speed, !player.paused, now()));
  on("slower", () => player.setPlayback(Math.max(0.25, player.speed / 2), player.paused, now()));
  on("faster", () => player.setPlayback(Math.min(64, player.speed * 2), player.paused, now()));
  on("back", () => void player.seek(player.frame - 60 * SECOND, now()));
  on("ahead", () => void player.seek(player.frame + 60 * SECOND, now()));
  return state;
}

function frameTimes(viewer) {
  const s = viewer.frameTimes.summary();
  const c = viewer.cpuTimes.summary();
  return { frameMs: s, cpuMs: c };
}

// Seeks to `target` and waits until the viewer draws it.
async function seekAndDraw(player, viewer, target, prefix) {
  const fetchedBefore = transferred(prefix);
  const started = performance.now();
  await player.seek(target, performance.now());
  const loaded = performance.now();
  const drawn = await until(() => viewer.units.frame >= target, SEEK_TIMEOUT_MS);
  const fetchedAfter = transferred(prefix);
  return {
    target,
    drawn,
    frameDrawn: viewer.units.frame,
    loadMs: Math.round(loaded - started),
    firstFrameMs: Math.round(performance.now() - started),
    transferred: {
      requests: fetchedAfter.requests - fetchedBefore.requests,
      transferBytes: fetchedAfter.transferBytes - fetchedBefore.transferBytes,
      encodedBytes: fetchedAfter.encodedBytes - fetchedBefore.encodedBytes,
    },
  };
}

async function play(canvas, params) {
  const rec = params.get("rec") ?? "/recording";
  const started = performance.now();
  const player = await openInWorker(rec);
  player.speed = Number(params.get("speed") ?? 1);
  await player.start(performance.now());
  const firstFrameMs = Math.round(performance.now() - started);
  const reader = new InterfaceReader(player.buffer, 0);
  const { viewer, adapter, gpuErrors } = await viewerFor(
    canvas,
    reader,
    params,
    player.manifest.replay.gameVersion,
  );
  const loop = drive(player);
  await until(() => viewer.framesDrawn > 0, 10_000);
  const firstDrawnMs = Math.round(performance.now() - started);
  await seconds(Number(params.get("play") ?? 10));
  const playing = {
    frame: player.frame,
    units: viewer.units.count,
    ...frameTimes(viewer),
    stats: { ...player.stats },
  };
  const seek = params.has("seek")
    ? await seekAndDraw(player, viewer, Number(params.get("seek")), rec)
    : null;
  if (params.has("seek")) {
    if (params.get("fit") === "units") viewer.fitUnits();
    viewer.frameTimes.reset?.();
    await seconds(Number(params.get("after") ?? 10));
  }
  await viewer.modelsSettled();
  const result = {
    adapter,
    manifest: {
      replay: player.manifest.replay,
      frames: player.manifest.frames,
      chunks: player.manifest.chunks.length,
      encoding: player.manifest.encoding,
      stride: player.manifest.stride,
    },
    firstFrameMs,
    firstDrawnMs,
    playing,
    seek,
    after: {
      frame: player.frame,
      units: viewer.units.count,
      ...frameTimes(viewer),
      stats: { ...player.stats },
    },
    fetched: transferred(rec),
    blockBytes: player.buffer.byteLength,
    models: modelSummary(viewer),
    memory: await pageMemory(),
    gpuErrors,
  };
  loop.running = false;
  if (seek && !seek.drawn)
    result.error = `frame ${seek.target} was not drawn within ${SEEK_TIMEOUT_MS} ms`;
  return result;
}

// A picture read back as {data (RGBA), width, height}, as compareImages takes a golden.
function asRgba(image) {
  const data = new Uint8ClampedArray(image.width * image.height * 4);
  const [ri, bi] = image.bgra ? [2, 0] : [0, 2];
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const from = y * image.bytesPerRow + x * 4;
      const to = (y * image.width + x) * 4;
      data[to] = image.bytes[from + ri];
      data[to + 1] = image.bytes[from + 1];
      data[to + 2] = image.bytes[from + bi];
      data[to + 3] = 255;
    }
  return { data, width: image.width, height: image.height };
}

async function pictures(viewer, reader) {
  const out = [];
  for (const view of CAMERA_PATH) {
    look(viewer, view, reader);
    await frames(SETTLE_FRAMES);
    out.push({ name: view.name, image: await viewer.readCanvas() });
  }
  return out;
}

// The camera path at `frame`: drawn from the engine's block (the dump) and
// from the recording, compared.
async function viewsAt(canvas, params, player, frame, game) {
  const dumps = params.get("dumps") ?? "/dumps";
  const block = await fetchGunzipped(
    `${dumps}/${params.get("dumpName") ?? "dump"}-${frame}.block.gz`,
  );
  const engineReader = new InterfaceReader(block.buffer, 0);
  const engine = await viewerFor(canvas, engineReader, params, game);
  await frames(5);
  await engine.viewer.modelsSettled();
  const expected = await pictures(engine.viewer, engineReader);
  engine.viewer.stop();
  await player.seek(frame, performance.now());
  player.setPlayback(1, true, performance.now());
  const reader = new InterfaceReader(player.buffer, 0);
  const played = await viewerFor(canvas, reader, params, game);
  await frames(5);
  await played.viewer.modelsSettled();
  const got = await pictures(played.viewer, reader);
  played.viewer.stop();
  const views = [];
  for (const [i, picture] of got.entries()) {
    const golden = expected[i];
    const comparison = compareImages(picture.image, asRgba(golden.image));
    views.push({
      name: picture.name,
      ...comparison,
      pass: withinTolerance(comparison),
      png: params.get("pngs") === "1" ? await pngDataUrl(picture.image, 640) : undefined,
      enginePng: params.get("pngs") === "1" ? await pngDataUrl(golden.image, 640) : undefined,
    });
  }
  return {
    frame,
    units: played.viewer.units.count,
    engineUnits: engine.viewer.units.count,
    views,
    gpuErrors: [...engine.gpuErrors, ...played.gpuErrors],
  };
}

async function views(canvas, params) {
  const player = await openInWorker(params.get("rec") ?? "/recording");
  const game = player.manifest.replay.gameVersion;
  const list = (params.get("frames") ?? "").split(",").filter(Boolean).map(Number);
  const out = [];
  for (const frame of list) out.push(await viewsAt(canvas, params, player, frame, game));
  const failed = out.flatMap((f) =>
    f.views.filter((v) => !v.pass).map((v) => `${f.frame}:${v.name}`),
  );
  return {
    stride: player.manifest.stride,
    quantised: player.manifest.quantised,
    frames: out,
    failed,
    error:
      params.get("expectPass") === "1" && failed.length > 0
        ? `views differ: ${failed.join(", ")}`
        : undefined,
  };
}

export async function runStream(canvas, params) {
  return params.get("views") === "1" ? views(canvas, params) : play(canvas, params);
}
