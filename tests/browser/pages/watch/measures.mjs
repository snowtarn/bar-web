// The watch test page's measured runs on top of the page's own (pages/player/watch/measures.mjs):
//   measure=alloc  what the page and the worker allocate (browser-test --alloc): `warm=S` s of
//                  play, `play=S` s as phase "play", then a seek to `seek=F` and `after=S` s as
//                  phase "seek", then `busy=S` s there; also with draw=0
//   measure=sound  play `play=S` seconds from `seek=F` and report what the sound did
//   measure=heap   report at one moment, for the runner's heap snapshots (browser-test
//                  --heap-owners): `at=idle` (first frame drawn, paused), `at=playing` (after
//                  `play=S` seconds with `view=A` and a unit selected) or `at=seek` (just after
//                  `seek=F`)
//   measure=drift  the playback's clock against the page's (timebase-check.mjs)
//   measure=rates  how often the minimap, the fog and the units change (update-rates.mjs)
//   measure=fogframes  pictures of the fog's edge moving (update-rates.mjs fogFrames)

import { modelSummary } from "../../../../pages/player/viewer/model-assets.mjs";
import { seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import {
  pageMeasures,
  seekFromParams,
  useInterface,
} from "../../../../pages/player/watch/measures.mjs";
import { firstUnit } from "../../../../pages/player/watch/playback-check.mjs";
import { InterfaceReader } from "../../../../renderer/ts/scene/dist/index.js";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { measureAlloc } from "./alloc.mjs";
import { measureDrift } from "./timebase-check.mjs";
import { fogFrames, measureRates } from "./update-rates.mjs";

const DRAWN = {
  alloc: (ctx, params) => measureAlloc(ctx, params, () => useInterface(ctx, params)),
  drift: measureDrift,
  heap: measureHeapAt,
  sound: measureSound,
  rates: watchRates,
  fogframes: watchFogFrames,
};

export const testMeasures = {
  withoutDrawing(ctx, params) {
    if (params.get("measure") === "alloc") return measurePlayerAlloc(ctx, params);
    return pageMeasures.withoutDrawing(ctx, params);
  },
  drawn(ctx, params) {
    const measure = DRAWN[params.get("measure")];
    return measure ? measure(ctx, params) : pageMeasures.drawn(ctx, params);
  },
};

// Plays `play=S` seconds (after a seek to `seek=F`) and reports what the
// sound did: events read, voices started, sounds fetched and their bytes.
async function measureSound(ctx, params) {
  const { player, viewer, sound } = ctx;
  if (!sound) return { error: "no sound (sound=0)" };
  await seekFromParams(player, viewer, params);
  const before = sound.stats();
  player.setPlayback(Number(params.get("speed") ?? 1), false, performance.now());
  await seconds(Number(params.get("play") ?? 20));
  const fetched = performance
    .getEntriesByType("resource")
    .filter((e) => sound.urls.some((url) => e.name.endsWith(url)));
  const after = sound.stats();
  const result = {
    frame: player.frame,
    before,
    after,
    msPerRead: after.reads > 0 ? after.ms / after.reads : 0,
    soundRequests: fetched.length,
    soundBytes: fetched.reduce((n, e) => n + (e.transferSize || e.encodedBodySize || 0), 0),
  };
  // the headless check: events arrive and sounds are asked for and played
  if (after.events === 0 || after.bank.requested === 0 || after.played === 0)
    result.error = "no sound events, requests or plays";
  return result;
}

// The player alone, as measurePlayer asks of it, in the allocation recorder's phases.
function measurePlayerAlloc(ctx, params) {
  const { player, driving, started } = ctx;
  const reader = new InterfaceReader(player.buffer, 0);
  const prepare = async () => {
    reader.writeViewRequest(Number(params.get("view") ?? 0));
    await seconds(1);
    reader.requestDetails(firstUnit(reader));
  };
  return measureAlloc({ player, viewer: null, started }, params, prepare).finally(() =>
    driving.stop(),
  );
}

// Stops at one moment (the page keeps playing) so that the runner takes its heap snapshots there.
async function measureHeapAt(ctx, params) {
  const { player, viewer } = ctx;
  const at = params.get("at") ?? "playing";
  if (at === "idle") {
    viewer.setPlayback({ speed: 1, paused: true });
    await seconds(3);
    return { at, frame: player.frame, units: viewer.units.count };
  }
  player.setPlayback(Number(params.get("speed") ?? 1), false, performance.now());
  const ui = await useInterface(ctx, params);
  await seconds(Number(params.get("play") ?? 20));
  if (at === "seek") {
    const target = Number(params.get("seek"));
    await player.seek(target, performance.now());
    await until(() => viewer.units.frame >= target, 60_000);
    await seconds(2);
  }
  await viewer.modelsSettled();
  return {
    at,
    frame: player.frame,
    units: viewer.units.count,
    viewShown: ui.viewShown,
    selected: ui.selected,
    player: { ...player.stats },
    models: modelSummary(viewer),
    gpuMemory: viewer.gpuMemory,
  };
}

// How often the minimap, the fog and the units in a team view change
// (update-rates.mjs), at each speed of `speeds=1,4` for `play=S` seconds, in
// ally team `view=A`'s view (after a seek to `seek=F` if given), then a switch
// to `switch=B` and back.
async function watchRates(ctx, params) {
  const { player, viewer, hud } = ctx;
  await seekFromParams(player, viewer, params);
  await Promise.race([viewer.modelsSettled(), seconds(20)]);
  const rates = await measureRates(viewer, hud.stats, {
    speeds: (params.get("speeds") ?? "1,4").split(",").map(Number),
    seconds: Number(params.get("play") ?? 10),
    allyTeam: Number(params.get("view") ?? 0),
    other: Number(params.get("switch") ?? 1),
  });
  ctx.driving.stop();
  return {
    adapter: ctx.adapter,
    map: ctx.map.error ?? "loaded",
    replay: player.manifest.replay,
    canvas: [viewer.canvasWidth, viewer.canvasHeight],
    devicePixelRatio,
    rates,
    gpuErrors: ctx.gpuErrors,
  };
}

// A sequence of pictures of the fog's edge moving (update-rates.mjs
// fogFrames), at game speed, after a seek to `seek=F`, in ally team `view=A`'s view.
async function watchFogFrames(ctx, params) {
  const { player, viewer } = ctx;
  await seekFromParams(player, viewer, params);
  viewer.setPlayback({ speed: Number(params.get("speed") ?? 1), paused: false });
  await Promise.race([viewer.modelsSettled(), seconds(20)]);
  const sequence = await fogFrames(viewer, pngDataUrl, {
    allyTeam: Number(params.get("view") ?? 0),
    count: Number(params.get("count") ?? 16),
    everyMs: Number(params.get("every") ?? 125),
    half: Number(params.get("half") ?? 900),
    width: Number(params.get("picture") ?? 480),
  });
  ctx.driving.stop();
  return {
    adapter: ctx.adapter,
    map: ctx.map.error ?? "loaded",
    sequence,
    gpuErrors: ctx.gpuErrors,
  };
}
