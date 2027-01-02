// Watch a recorded replay with the viewer's interface and no engine (docs/site.md). Needs no
// shared memory and no cross-origin isolation.
//   /replays/watch/<id>  the replay (on a page that is a file: ?replay=<id>)
//   &t=, &cam=      a share link's time and camera
//   &ground=0       no ground textures: the minimap alone
//   &groundtextures=G  auto (default), full or reduced (the phone set's half size)
//   &bc=0           as a device without BC texture compression
//   &textures=P     auto (default), decode (no phone set), astc or etc2
//   &texsize=S      the phone set's half or full size; default: the device profile's
//   &profile=P      the device profile: auto (default), low or standard
//   &measure=1      play `play=S` seconds (at `speed=N`), seek to `seek=F`, play `after=S`
//                   seconds, with `view=A` and a unit selected, and report
//   &loadbytes=N    bytes of files the model loader takes per drawn frame (0: no limit)
//   &scale=S        the render scale: auto (default) or canvas pixels per CSS pixel
//   &minimaphz=N    minimap unit dots written N times a second (0: every frame)
//   &renderer=R     webgpu or webgl2 to force one; default: auto, else the saved choice
//   &specular=S     the ground's specular texture: auto (default), on or off
//   &quality=Q      low, medium, high or auto; default: the saved choice
//   &overlay=1      the on-screen information (frame rate, units drawn); 0: off
//   &measure=playback  play `play=S` seconds at `speed=N` and report the stalls
//   &draw=0         (with measure=1 or playback) the player alone, no renderer
//   &sound=S        0: no sound; on: started at once; muted: muted at once
// The test page (tests/browser/pages/watch/) adds measure=alloc, sound, heap, drift, rates and
// fogframes.

import { MINIMAP_SUFFIX, readKtx2, readSmf } from "../../../renderer/ts/assets/dist/index.js";
import {
  CAMERA_KEYS,
  groundLevelSetting,
  InterfaceReader,
  lostMessage,
  rendererSetting,
  steppedDown,
} from "../../../renderer/ts/scene/dist/index.js";
import {
  COMPUTER_BUDGET_BYTES,
  decodedAheadBudget,
  isNewerFormat,
  isOlderFormat,
  openInWorker,
  PHONE_BUDGET_BYTES,
  transferOfEntry,
} from "../../../renderer/ts/stream/dist/index.js";
import { finerModelsAt } from "../../shared/finer-models.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { storageRefused } from "../../shared/storage.mjs";
import { PROBLEMS } from "../../ui/problems.mjs";
import { mountToasts } from "../../ui/toasts.mjs";
import { trackedSeek, trackUiReady } from "../../usage/track.mjs";
import { RecordedCursors } from "../cursors/source.mjs";
import { createMapMetal } from "../features/map-metal.mjs";
import { startOverlays } from "../features/overlays.mjs";
import { useReplayDefaults } from "../features/range-settings.mjs";
import { limiter } from "../replay/game-files.mjs";
import { mountSound, preloadSet } from "../sound/mount-sound.mjs";
import { helpMode } from "../ui/help-model.mjs";
import { mountLoadScreen } from "../ui/load-screen.mjs";
import { moveCamera } from "../ui/move-camera.mjs";
import { drawingFailure, PageProblem, showPageProblem } from "../ui/page-problem.mjs";
import { startFrom } from "../ui/resume.mjs";
import {
  groundTexturesSetting,
  rendererNotice,
  rendererStart,
  specularSetting,
} from "../ui/settings.mjs";
import { watchSnapshot } from "../viewer/about-snapshot.mjs";
import { createViewer, startRendering } from "../viewer/create-viewer.mjs";
import { finerModels, withFinerModels } from "../viewer/finer-models.mjs";
import { failedGround, retryWhileFailing } from "../viewer/ground-retry.mjs";
import { loadGround } from "../viewer/ground-textures.mjs";
import { mountHud } from "../viewer/hud.mjs";
import { enableDecals, iconAssets, modelAssets } from "../viewer/model-assets.mjs";
import {
  mountPlayerInterface,
  rendererLabel,
  rendererOption,
  showMapColours,
  viewerQuality,
} from "../viewer/page-shell.mjs";
import { phoneTextures } from "../viewer/phone-textures.mjs";
import { readLostAgain } from "../viewer/read-again.mjs";
import { seconds, until } from "../viewer/waits.mjs";
import { assetReader, previewReader } from "./assets.mjs";
import { profileAndScale } from "./device.mjs";
import { takeEarly } from "./early-files.mjs";
import { GraphicsRecovery } from "./graphics-recovery.mjs";
import { groundChoice, groundInputs, stepUpLater } from "./ground-level.mjs";
import { LinkGate, recordingTransfers } from "./link-gate.mjs";
import { watchLoading } from "./load-steps.mjs";
import { pageMeasures, watchLongTasks } from "./measures.mjs";
import { fetchMinimap, minimapLevels } from "./minimap-file.mjs";
import { watchDecodeLimit } from "./notice.mjs";
import { openRecording } from "./recording-open.mjs";
import { siteSource } from "./site-source.mjs";
import { playerTransport, sideFile } from "./transport.mjs";
import { recordedMusic } from "./watch-music.mjs";

useReplayDefaults();

// An automatic ground below full is judged again on the measured link rate.
const GROUND_STEP_UP = { everyMs: 30_000, times: 10 };

function storageNote() {
  const { title, text } = PROBLEMS.storageRefused();
  return `${title}. ${text}`;
}

// Model and texture files the loader fetches at a time (the link gate caps the page's own).
const MODEL_FILES_AT_ONCE = 8;
// As many icons wait at the gate: a far unit is a box until it has both, so they take turns.
const ICONS_AT_ONCE = 8;
const STREAM_AHEAD_FOR_SOUND = 15; // frames the stream holds before a sound may be fetched

function smfBytes(viewer, assets) {
  return assets.read(viewer.map.fileName).then((bytes) => {
    if (!bytes) throw new Error(`the recording's assets have no ${viewer.map.fileName}`);
    return bytes;
  });
}

// (tools/replay asset-set.ts)
const MAPINFO_FILE = "mapinfo.lua";

// An older recording has no mapinfo.lua: no spots. A map that cannot be read leaves the promise
// unsettled: no spots.
function recordedMetal(viewer, assets) {
  const metal = createMapMetal();
  const mapinfo = assets.read(MAPINFO_FILE).catch(() => null);
  Promise.all([smfBytes(viewer, assets), mapinfo])
    .then(([bytes, info]) => metal.provide(readSmf(bytes), info))
    .catch(() => {});
  return metal.promise;
}

// The minimap file when there is one, else the minimap in the map file (several MB).
async function mapColours(viewer, minimap, assetsReady, { bc }) {
  const levels =
    (await minimap?.then(minimapLevels).catch(() => null)) ??
    readSmf(await smfBytes(viewer, (await assetsReady).reader)).minimap;
  showMapColours(viewer, levels, bc);
  return {};
}

async function phoneMinimap(viewer, assets) {
  const bytes = await assets.read(`${viewer.map.fileName}${MINIMAP_SUFFIX}`);
  if (bytes) viewer.setMapTexture(readKtx2(bytes));
}

// A reduced ground is the phone set's: a device that takes none of its formats draws the minimap alone.
async function groundAfter(viewer, assets, { bc, ground, phone, specular, level }) {
  if (!ground) return { skipped: "ground=0" };
  if (level === "none") return { skipped: "no ground textures: the minimap alone" };
  const phoneTiles = [...phone.chosen.keys()].some((path) => path.endsWith(".smt"));
  if (level === "reduced" && !phoneTiles)
    return { skipped: "reduced ground: the device takes none of the phone set's formats" };
  const smf = readSmf(await smfBytes(viewer, assets));
  const options = { level, bc: bc && viewer.supportsBc, maxSize: viewer.maxTextureSize };
  return loadGround(viewer, smf, assets.read, { ...options, phoneTiles, specular });
}

// content: {base, fallbacks}
const contentReader = (list, content, groups, fetchFn) =>
  assetReader(list, content.base, { groups, fetchFn, fallbacks: content.fallbacks });

const contentPreviews = (list, content, fetchFn) =>
  previewReader(list, content.base, { fetchFn, fallbacks: content.fallbacks });

async function withPhoneSet(viewer, listed, rec, content, { bc }, textures) {
  const caps = { ...viewer.caps, bc: bc && viewer.supportsBc };
  const fetchSide = listed.gate.at("side");
  const phone = await phoneTextures(rec, listed.list, caps, textures, fetchSide);
  const { groups, fetchFn } = listed;
  const reader =
    phone.chosen.size > 0 ? contentReader(phone.list, content, groups, fetchFn) : listed.reader;
  return { phone, assets: reader };
}

// Requests go through the link gate, after the stream's needs.
async function assetList(player, rec, content, { ground }, gate) {
  const fetchFn = gate.fetch;
  const file = player.manifest.assets?.file;
  const response = file ? await gate.at("needed")(new URL(file, rec)) : null;
  if (response && !response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  const list = response ? await response.json() : { files: [] };
  const groups = ["models", "interface", "map", "effects", ...(ground ? ["ground"] : [])];
  return { list, groups, fetchFn, gate, reader: contentReader(list, content, groups, fetchFn) };
}

// The early fetch's minimap when it got it, else the page's own.
async function minimapBytes(url, fetchFn) {
  return (await takeEarly("minimap", url)) ?? fetchMinimap(url, fetchFn);
}

const onPhone = () => matchMedia("(pointer: coarse)").matches;

// Less on a phone, whose data plan pays for what a seek throws away.
function bufferBudget() {
  return onPhone() ? PHONE_BUDGET_BYTES : COMPUTER_BUDGET_BYTES;
}

// A hidden page fetches nothing ahead.
function followVisibility(player) {
  const tell = () => player.setVisible(document.visibilityState !== "hidden");
  document.addEventListener("visibilitychange", tell);
  tell();
}

// A start elsewhere than the first frame is told as a seek (via "link", "resume" or "auto").
// `seconds`: from the first frame, for one who does not know the recording's frames.
function seekToStart(player, { via, seconds = null, ...start }) {
  const { first, last, perSecond } = player.manifest.frames;
  const frame = start.frame ?? (seconds === null ? null : Math.round(first + seconds * perSecond));
  const target = frame === null ? first : Math.min(last, Math.max(first, frame));
  const seek = () => player.seek(target, performance.now());
  if (via === null) return seek();
  return trackedSeek(seek, { from: 0, to: (target - first) / perSecond, via });
}

// `drawn` resolves once `tell` is called.
function firstPicture() {
  let tell;
  const drawn = new Promise((resolve) => {
    tell = resolve;
  });
  return { drawn, tell };
}

// What is loaded after the first picture would be handed to the GPU before a slow one has shown it.
function onScreen(viewer) {
  return Promise.race([viewer.gpuDone(), seconds(1)]);
}

// A recording whose damage shows only as it plays ends in a card.
function playbackFailed(error, source) {
  const problem = new PageProblem("damaged", { cause: error });
  console.error(error);
  showPageProblem(problem);
  source.failed?.(problem);
}

function drive(player, onFail = () => {}) {
  const state = { running: true, reports: null };
  const loop = () => {
    if (!state.running) return;
    try {
      player.tick(performance.now());
      state.reports?.();
    } catch (error) {
      state.running = false;
      return onFail(error);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return {
    followBars(viewer) {
      let last;
      let restarts;
      state.reports = () => {
        if (!viewer.showBars) return;
        const report = player.unitReports();
        const epoch = viewer.epoch;
        if (report === last && restarts === epoch.restarts) return;
        viewer.setUnitStates(report.states);
        viewer.setUnitBars(report.bars);
        last = report;
        restarts = epoch.restarts;
      };
    },
    stop: () => {
      state.running = false;
    },
  };
}

// Sounds are fetched at the gate's last rank, and only while the stream has its next second.
function watchSound(player, viewer, list, content, params, profile, gate) {
  const mode = params.get("sound");
  if (mode === "0") return null;
  const fetchFn = gate.at("sound");
  const music = recordedMusic({
    player,
    gameName: player.manifest.replay?.gameVersion,
    base: content.base,
    fallbacks: content.fallbacks,
    fetchFn: gate.at("music"),
  });
  const reader = contentReader(list, content, ["sounds"], fetchFn);
  const streamReady = () => {
    const s = player.status(performance.now());
    return !s.seeking && s.waitingFor === null && s.queued >= STREAM_AHEAD_FOR_SOUND;
  };
  const sound = mountSound(viewer, {
    read: reader.read,
    preload: preloadSet(list),
    streamReady,
    seeking: () => player.isSeeking,
    onAudible: (on) => player.wantSound(on),
    sendMusic: music.sendMusic,
    readMusic: music.readMusic,
    phone: matchMedia("(pointer: coarse)").matches,
    profile: () => profile.current().name,
    params,
  });
  if (mode === "on" || mode === "muted") sound.setMuted(mode === "muted");
  sound.urls = [...reader.index.values()].map((f) => f.url); // for measuring what was fetched
  sound.recordedMusic = music; // the recording's statistics reach it (mountUi)
  music.start(sound);
  return sound;
}

function watchProfileAndScale(page, viewer, gpuInfo, params, finer) {
  let quality = null;
  const { profile, scale } = profileAndScale(viewer, gpuInfo, params, {
    onQuality: () => quality?.reapply(),
    log: (entry) => page.debug?.note?.(entry),
  });
  const onQuality = (name) => void finer.qualityIs(name, viewer);
  quality = viewerQuality(viewer, params, () => profile.current().quality, onQuality);
  return { profile, scale, quality };
}

// Cursors are fetched only once shown, behind the stream's files.
function mountUi(page, player, viewer, hud, rec, sound, settings, gate) {
  const fetchFn = gate.at("side");
  const ui = mountPlayerInterface(viewer, hud, page.canvas, {
    sound,
    cameraKeys: CAMERA_KEYS,
    ...settings,
    transport: playerTransport(player, viewer),
    helpMode: helpMode(new URLSearchParams(location.search), {
      automated: navigator.webdriver === true,
    }),
  });
  sideFile(rec, "stats.json", fetchFn).then((stats) => {
    if (!stats) return;
    ui.setStats(stats);
    sound?.recordedMusic?.setStats(stats);
  });
  sideFile(rec, "cameras.json", fetchFn).then((cameras) => cameras && ui.setCameras(cameras));
  ui.setCursors(new RecordedCursors(rec, gate.at("cursors")));
  return ui;
}

// The replay's own moment for a page that lost its graphics; what goes on without a picture rests.
function followMoment(recovery, ui, transport) {
  recovery.follow({
    capture: ui.moment,
    rest: () => transport.setPlayback(transport.speed(), true),
  });
}

function openLoading(recovery) {
  const note = recovery.moment ? PROBLEMS.graphicsReturning().text : "";
  return watchLoading(mountLoadScreen(document.body, {}, { note }));
}

// A PageProblem gets its card (the console has the details), anything else the status line.
export function showFailure(error, status, { loading = null, recovery = null } = {}) {
  loading?.done();
  if (recovery?.explains(error)) return recovery.lost();
  if (error instanceof PageProblem) {
    status.textContent = "";
    showPageProblem(error);
  } else if (!error?.shown) status.textContent = `error: ${error?.message ?? error}`;
}

/** `source`: where the recording comes from, and what is its page's alone (site-source.mjs). */
export async function watch(page, params, measures = pageMeasures, source = siteSource) {
  const opened = performance.now();
  const longTasks = watchLongTasks();
  const recovery = new GraphicsRecovery(params, {
    start: (moment) => startFrom(params, { moment }),
  });
  page.recovery = recovery;
  const start = { ...startFrom(params, { moment: recovery.moment }), ...source.start?.(recovery) };
  const { addresses, loading, waited } = await source.open(page.canvas, () => {
    page.loading = openLoading(recovery);
    return page.loading;
  });
  const started = waited ? performance.now() : opened;
  loading.heading(addresses.details);
  const { rec, minimap: minimapUrl } = addresses;
  const content = { base: addresses.content, fallbacks: addresses.fallbacks };
  const options = { bc: params.get("bc") !== "0", ground: params.get("ground") !== "0" };
  const textures = { path: params.get("textures") ?? "auto", size: "half" };
  const draw = params.get("draw") !== "0";
  // Started at once: the renderer's device and pipelines (or context and programs), the map's
  // minimap and the recording.
  const rendererChoice = rendererStart(params);
  const picture = firstPicture();
  const gpu = draw
    ? startRendering(page.canvas, rendererSetting(rendererChoice), { firstPicture: picture.drawn })
    : null;
  const gate = new LinkGate(source.fetch);
  const site = await readSite(location.href); // read already, for the addresses
  const finer = finerModels(gate.at("model"), finerModelsAt(site));
  const minimap = draw && minimapUrl ? minimapBytes(minimapUrl, gate.at("needed")) : null;
  minimap?.catch(() => {});
  loading.step("recording");
  const opening = {
    budgetBytes: bufferBudget(),
    decodedAheadBytes: decodedAheadBudget(onPhone()),
    aheadAfterPicture: true,
  };
  const env = { fetch: source.fetch, navigator };
  const player = await openRecording(
    () => openInWorker(rec, { ...opening, ...source.opening?.() }),
    rec,
    {
      env,
      onWait: (ms) => loading.step(`opening the recording again in ${ms / 1000} s`),
      isNewer: isNewerFormat,
      isOlder: isOlderFormat,
    },
  ).catch(async (e) => {
    loading.fail("recording", e.cause ?? e, rec);
    throw (await source.problem?.(e)) ?? e;
  });
  page.debug?.attachPlayer(player);
  page.usage?.attachPlayer(player);
  followVisibility(player);
  gate.follow(player);
  const assetsReady = assetList(player, rec, content, options, gate);
  assetsReady.catch(() => {});
  const firstFrame = seekToStart(player, start);
  if (!draw) {
    await firstFrame;
    loading.done();
    player.reportTransfers(recordingTransfers(rec, transferOfEntry));
    player.firstPictureDrawn();
    const firstPictureMs = Math.round(performance.now() - started);
    const driving = drive(player);
    const fetchFn = gate.at("side");
    const ctx = { player, driving, rec, started, firstPictureMs, fetchFn, longTasks };
    return measures.withoutDrawing(ctx, params);
  }
  loading.step("renderer");
  const toasts = mountToasts(document.body);
  const reader = new InterfaceReader(player.buffer, 0);
  const {
    viewer,
    adapter,
    gpuErrors,
    choice,
    gpu: gpuInfo,
  } = await createViewer(page.canvas, reader, {
    started: gpu,
    skip: params.get("skip"), // WebGL2 passes to leave out, to measure them (webgl2's passes/pass-list.ts)
    onLost: (lost) => {
      console.warn(lostMessage(lost));
      recovery.lost();
    },
  }).catch((e) => {
    loading.fail("renderer", e);
    throw e instanceof PageProblem ? e : new PageProblem(drawingFailure(), { cause: e });
  });
  viewer.followUnitsBefore(() => player.takeUnitsBefore());
  page.debug?.attachViewer(viewer, { adapter, choice, gpu: gpuInfo });
  const { profile, scale, quality } = watchProfileAndScale(page, viewer, gpuInfo, params, finer);
  page.usage?.attachProfile(() => profile.current().name);
  const specular = specularSetting({
    params,
    profile: () => profile.current().name,
    reload: (address) => location.replace(address),
  });
  const groundTextures = groundTexturesSetting({
    params,
    rule: { judge: groundLevelSetting, stepDown: steppedDown },
  });
  textures.size = params.get("texsize") ?? profile.current().textureSize;
  if (params.has("minimaphz")) viewer.setMinimapRate(Number(params.get("minimaphz")));
  if (start.camera) moveCamera(viewer, start.camera); // before the first picture, or it jumps after it
  const driving = drive(player, (error) => playbackFailed(error, source));
  loading.step("map");
  const map = await mapColours(viewer, minimap, assetsReady, options).catch((e) => ({
    error: `${e?.message ?? e}`,
  }));
  loading.step("frame");
  await firstFrame.catch((e) => {
    loading.fail("frame", e, rec);
    throw new PageProblem("damaged", { cause: e });
  });
  loading.step("picture");
  const drawn = viewer.framesDrawn;
  await until(() => viewer.framesDrawn > drawn, 30_000);
  recovery.pictured();
  performance.mark("first-picture"); // the first-picture budget's end
  picture.tell();
  player.reportTransfers(recordingTransfers(rec, transferOfEntry));
  player.firstPictureDrawn();
  driving.followBars(viewer);
  loading.done();
  const firstFrameMs = Math.round(performance.now() - started);
  page.usage?.firstPicture(firstFrameMs, loading.spent());
  if (map.error)
    toasts.show({
      kind: "error",
      text: `The map's colours did not load (${map.error}); reload the page to try again.`,
    });
  const notice = rendererNotice(choice, rendererChoice);
  if (notice) toasts.show(notice);
  if (source.keeps !== false && storageRefused())
    toasts.show({ kind: "warning", text: storageNote() });
  watchDecodeLimit(viewer, (spec) => toasts.show(spec));
  await onScreen(viewer);
  const listed = await assetsReady;
  const inputs = groundInputs({ viewer, list: listed.list });
  const level = groundTextures.decide(profile.current(), inputs);
  page.debug?.note?.({
    kind: "ground-textures",
    setting: groundTextures.setting,
    inputs,
    level: level.level,
    why: groundTextures.why,
  });
  const { phone, assets } = await withPhoneSet(viewer, listed, rec, content, options, {
    ...textures,
    ground: groundChoice(level.level),
  });
  page.debug?.note?.({ kind: "ground-specular", on: specular.on, why: specular.why });
  const sound = watchSound(player, viewer, listed.list, content, params, profile, gate);
  page.usage?.attachSound(sound);
  const modelFetch = gate.at("model");
  const models = contentReader(listed.list, content, ["models", "interface"], modelFetch);
  const previews = contentPreviews(listed.list, content, modelFetch);
  const readModelFile = (path) => (/\.s3o$/i.test(path) ? models : assets).read(path);
  const bc = options.bc && viewer.supportsBc;
  const assetsOfModels = modelAssets(readModelFile, { bc, preview: previews.read });
  viewer.enableModels(withFinerModels(assetsOfModels, finer), {
    ...(params.has("loadbytes") ? { loadBytesPerFrame: Number(params.get("loadbytes")) } : {}),
    concurrency: MODEL_FILES_AT_ONCE,
  });
  readLostAgain([viewer, finer]);
  const iconTurn = limiter(ICONS_AT_ONCE);
  viewer.enableIcons(iconAssets((path) => iconTurn(() => models.read(path))));
  enableDecals(viewer, assets.read, { bc: options.bc });
  const hud = mountHud(document.body, viewer, { read: assets.read, canvas: page.canvas });
  startOverlays({
    mode: "recorded",
    viewer,
    canvas: page.canvas,
    read: assets.read,
    mapMetal: recordedMetal(viewer, assets),
  });
  const renderer = { choice, setting: rendererChoice, adapter, gpu: gpuInfo };
  const ui = mountUi(
    page,
    player,
    viewer,
    hud,
    rec,
    sound,
    {
      toasts,
      ...source.settings,
      moment: recovery.moment,
      resolution: scale,
      quality,
      specular,
      groundTextures,
      renderer: rendererOption(rendererChoice, choice),
      rendererLabel: rendererLabel(choice, adapter),
      snapshot: watchSnapshot({
        player,
        viewer,
        renderer,
        textures: () => ({
          phone: phone.summary,
          size: textures.size,
          groundTextures,
          specular,
        }),
        profile: profile.get,
      }),
    },
    gate,
  );
  followMoment(recovery, ui, playerTransport(player, viewer));
  // read by the phone checks (tests/browser/phone) and the hosted checks
  globalThis.ui = { player, viewer, hud, ui, sound, profile: profile.get, renderer };
  trackUiReady();
  source.mounted({ ui, player, viewer, addresses, site, gate });
  await phoneMinimap(viewer, assets).catch(() => {}); // the first picture's minimap stays
  // one ground load at a time
  const groundAt = async (at) => {
    const own = at === level.level ? { phone, assets } : await groundSources(at);
    return groundAfter(viewer, own.assets, {
      ...options,
      phone: own.phone,
      specular: specular.on,
      level: at,
    }).catch(failedGround);
  };
  const groundSources = (at) =>
    withPhoneSet(viewer, listed, rec, content, options, { ...textures, ground: groundChoice(at) });
  let groundLoads = groundAt(groundTextures.level);
  const groundTo = (at) => {
    page.debug?.note?.({ kind: "ground-textures", level: at, why: groundTextures.why });
    groundLoads = groundLoads.then(async () => {
      map.ground = await groundAt(at);
      if (map.ground.skipped) viewer.setGround(null);
    });
  };
  profile.onChange((p) => {
    if (groundTextures.stepDown(p)) groundTo("reduced");
  });
  groundTextures.onChange((chosen) => groundTo(chosen.level));
  stepUpLater(
    () => groundTextures.stepUp(profile.current(), groundInputs({ viewer, list: listed.list })),
    () => groundTo(groundTextures.level),
    { ...GROUND_STEP_UP, isFull: () => groundTextures.level === "full" },
  );
  map.ground = await groundLoads;
  retryWhileFailing(
    () => map.ground,
    () => {
      groundTo(groundTextures.level);
      return groundLoads;
    },
  );
  return measures.drawn(
    {
      player,
      viewer,
      hud,
      ui,
      assets,
      driving,
      sound,
      adapter,
      gpuErrors,
      map,
      options: { ...options, textures: { ...textures, phone: phone.summary } },
      profile,
      started,
      firstFrameMs,
      rec,
      fetchFn: gate.at("side"),
      longTasks,
    },
    params,
  );
}
