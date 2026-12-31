// The viewer page: runs the simulation worker and draws from the engine's render interface
// with renderer v0 inside the shared interface (docs/engine-port.md).

import {
  AnswerChannel,
  CAMERA_KEYS,
  CommandChannel,
  DEFAULT_PRESET,
  InterfaceReader,
  isPreset,
  locate,
  lostMessage,
  PLAY_CAMERA_KEYS,
  preset,
  UiChannelReader,
} from "../../../renderer/ts/scene/dist/index.js";
import { browserStorage } from "../../shared/storage.mjs";
import { layoutOf } from "../../ui/layout.mjs";
import { usageHandle } from "../../usage/index.mjs";
import { trackError } from "../../usage/track.mjs";
import { createDataSource } from "../features/data-source.mjs";
import { createGameData } from "../features/game-data.mjs";
import { createMapMetal } from "../features/map-metal.mjs";
import { startOverlays } from "../features/overlays.mjs";
import { gameClock } from "../history/game-log.mjs";
import { keepWatched } from "../history/watch-record.mjs";
import { errorText } from "../replay/error-text.mjs";
import { createFileWaits } from "../replay/file-wait.mjs";
import { loadMemory } from "../replay/load-memory.mjs";
import { QUIET_MS } from "../replay/load-quiet.mjs";
import { createLoading } from "../replay/loading.mjs";
import { makeSimWorker } from "../replay/make-sim-worker.mjs";
import { requestInfo } from "../replay/replay-link.mjs";
import { didNotLoad } from "../replay/sturdy-worker.mjs";
import { startPlay } from "../skirmish/play.mjs";
import { trackEngineLoaded } from "../skirmish/usage-events.mjs";
import { createEngineWatch, logButton, statusLine } from "../spectate/engine-watch.mjs";
import { watchHandoverPing } from "../spectate/game-ping.mjs";
import { reportConnect } from "../spectate/handover.mjs";
import { logWithoutPeople, namesInGame } from "../spectate/log-lines.mjs";
import { nameIn, nameOfGame, watchSync } from "../spectate/sync-warning.mjs";
import { inWords, NOTICE_STRINGS } from "../ui/bar-notice.mjs";
import { liveChatLine, sayLine, spectatorNames } from "../ui/engine-chat.mjs";
import { mountLoadScreen } from "../ui/load-screen.mjs";
import { PageProblem, showPageProblem } from "../ui/page-problem.mjs";
import { phoneBarSettings, startPreset } from "../ui/phone-defaults.mjs";
import { leavePlayersToBar } from "../ui/player-wiring.mjs";
import { renderResolution } from "../ui/render-resolution.mjs";
import { rendererNotice } from "../ui/settings.mjs";
import { linkTo } from "../ui/share-link.mjs";
import { engineReplayInfo, engineSnapshot } from "./about-snapshot.mjs";
import { measuredAfterEnd, setupStep } from "./after-end.mjs";
import { createViewer, startRendering } from "./create-viewer.mjs";
import { deadline } from "./deadline.mjs";
import { desyncNotice } from "./desync-notice.mjs";
import { heldAtEnd } from "./engine-transport.mjs";
import { mountEngineUi } from "./engine-ui.mjs";
import { markFirstPicture } from "./first-picture.mjs";
import { readGameJson } from "./game-json.mjs";
import { mountHud } from "./hud.mjs";
import { startLiveWatch } from "./live-watch.mjs";
import { endLoadScreen, loadOver } from "./load-end.mjs";
import { headingOfBattle, headingOfReplay } from "./load-heading.mjs";
import { loadTimeline, pageMs } from "./load-timeline.mjs";
import { backdropAddress, showMapBackdrop } from "./map-backdrop.mjs";
import { loadMapTexture } from "./map-texture.mjs";
import { enableDecals, enableModels, iconAssets } from "./model-assets.mjs";
import { judgedRun, viewerSettings } from "./options.mjs";
import { pageReads } from "./page-reads.mjs";
import { rendererLabel, rendererOption, viewerQuality } from "./page-shell.mjs";
import { rendererMissing, stopUndrawn } from "./renderer-missing.mjs";
import { replayFileBytes } from "./replay-file.mjs";
import { panelsOf, showsBarPlayers, startReplayPanels } from "./replay-panels.mjs";
import { createSpeedMeter, playingText } from "./sim-speed.mjs";
import { sleepSwitch } from "./sleep-switch.mjs";
import { nextLook, until } from "./waits.mjs";

const STATUS_MS = 250;
const OPENING_FRAMES = 10 * 30; // a replay shows the start boxes this long
const LAST_FRAME_WAIT_MS = 10_000; // the interface waits this long for the replay's length
const CONSOLE_TAG = "[RenderInterface]"; // engine log lines also shown in the console as they come

// The exporter's own log lines also go to the console, so a run that times out still shows
// how far it got.
export function watchWorker(worker, run) {
  const loading = createLoading({
    show: (_text, snapshot) => run.loadScreen?.update(snapshot, loading.history()),
    memory: loadMemory(browserStorage(), globalThis.location?.pathname ?? ""),
    quietMs: QUIET_MS,
  });
  Object.defineProperty(run, "status", { get: () => run.playing ?? loading.text() });
  run.loadEnded = loading.loaded;
  run.loadMoved = loading.moved;
  run.loadFailed = (error) => loading.receive({ error }); // the page's own failure, not the worker's
  run.loadBytes = loading.bytes;
  run.loadStop = loading.stop;
  let engine;
  let finished;
  const engineReady = new Promise((resolve) => {
    engine = resolve;
  });
  const done = new Promise((resolve) => {
    finished = resolve;
  });
  let mapStored;
  run.mapStored = new Promise((resolve) => {
    mapStored = resolve;
  });
  let snapshotThere;
  run.snapshotThere = new Promise((resolve) => {
    snapshotThere = resolve;
  });
  const fileWaits = createFileWaits();
  worker.onmessage = ({ data }) => {
    if (data.log) run.log.push(...data.log);
    if (data.log) run.onLog?.(data.log);
    if (data.log) for (const listen of run.logListeners ?? []) listen(data.log);
    if (data.log) for (const line of data.log) if (line.includes(CONSOLE_TAG)) console.info(line);
    if (data.progress?.lastFrame) run.lastFrame = data.progress.lastFrame;
    if (data.progress?.census) run.workerCensus = data.progress.census;
    if (data.progress?.desync !== undefined) run.desynced(data.progress.desync);
    if (data.phase) run.phases.push({ phase: data.phase, atMs: pageMs(data.at) });
    if (data.mark) run.phases.push({ phase: data.mark, atMs: pageMs(data.at) });
    if (data.mapStored) mapStored();
    if (data.snapshotThere !== undefined) snapshotThere(data.snapshotThere);
    if (data.barConfig) run.barConfig?.(data.barConfig);
    if (data.waitingFor !== undefined) {
      run.engineWatch?.waitingFor(data.waitingFor?.path ?? null);
      fileWaits(data.waitingFor);
    }
    if (data.gameSocketClosed) run.live?.socketClosed();
    if (data.gameSocketClosed) run.onSocketClosed?.();
    if (data.news) data.news.onmessage = ({ data: news }) => loading.receive(news);
    loading.receive(data);
    if (data.engine) engine(data.engine);
    if (data.done) finished(data.done);
    if (data.error) finished({ error: data.error, reason: data.reason, host: data.host });
  };
  worker.onerror = (event) => {
    const failure = workerFailure(event);
    trackError("worker", { message: failure.error, stack: placeOf(event) }, { worker: "engine" });
    loading.receive(failure);
    finished(failure);
  };
  // the engine's last lines go with a failure's error
  usageHandle()?.attachLog(() => logWithoutPeople(run.log, namesOf(run)));
  return { engineReady, done };
}

// run.handover: a game handed over by the lobby or a room.
export const namesOf = ({ handover, viewer }) => namesInGame({ self: nameIn(handover), viewer });

const workerFailure = (event) =>
  didNotLoad(event)
    ? { error: "the engine's worker did not load", reason: "network" }
    : { error: `worker error: ${event.message}` };

export const placeOf = (event) =>
  event.filename ? `    at ${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}` : "";

function mapBackdrop(canvas, request) {
  const address = backdropAddress(request);
  return address ? showMapBackdrop(canvas, address) : null;
}

// Polls until the engine has published its interface block.
export async function openInterface(memory, locator) {
  if (locator === 0) throw new Error("this engine build has no render interface");
  for (;;) {
    const found = locate(memory.buffer, locator);
    if (found !== null) {
      const reader = new InterfaceReader(memory.buffer, found.block, memory);
      if (reader.running)
        return {
          reader,
          address: found.block,
          commands: found.commands,
          answers: found.answers,
          ui: found.ui,
        };
    }
    await nextLook();
  }
}

// After loading, only what the playback bar does not show: a seek's progress and the
// renderer's notices. run.playing keeps frame and speed for a run that reports at its deadline.
function showStatus(status, run) {
  const meter = createSpeedMeter();
  return setInterval(() => {
    const v = run.viewer;
    if (!loadOver(v, Boolean(run.live))) {
      if (!run.loadScreen) status.textContent = run.status;
      return;
    }
    endLoadScreen(run);
    meter.add(v.units.frame, performance.now());
    const { wantedSpeed, paused } = v.playback;
    run.playing = playingText({
      frame: v.units.frame,
      lastFrame: run.lastFrame,
      fps: meter.fps(),
      wantedSpeed,
      paused,
    });
    run.engineWatch?.seen(run.published?.(), paused);
    run.sleepSwitch?.set(run.live?.skipSleep({ frame: v.units.frame }) ?? false);
    const stalled = run.engineWatch?.stopped();
    const ended = run.live?.ended(stalled);
    if (ended) run.record?.end("ended");
    const stopped = run.live ? run.live.stoppedText(stalled) : stalled;
    if (stalled && stopped === stalled && !ended) logButton(document.body, run.log);
    const playback = run.live
      ? livePlayback(run, { frame: v.units.frame, fps: meter.fps(), paused })
      : run.ui?.transport.text();
    status.textContent = statusLine({ notice: run.notice, ended, stopped, playback });
  }, STATUS_MS);
}

// The status line shows it only until the playback bar is there.
function livePlayback(run, { frame, fps, paused }) {
  const where = { frame, fps, paused, sleep: run.sleepSwitch?.counts() };
  run.liveBar = run.live.bar(where);
  if (!run.liveBar) return run.live.text(where);
  return run.ui ? "" : run.liveBar.full;
}

// `checked`: the problems a test harness found.
function combine(done, run, viewerResult, info, checked) {
  const gpuProblems = (info.gpuErrors ?? []).map((e) => `GPU: ${e}`);
  const problems = [
    ...(done?.error ? [done.error] : []),
    ...(viewerResult?.error ? [viewerResult.error] : []),
    ...checked,
    ...gpuProblems,
  ];
  const result = {
    ...done,
    phases: run.phases,
    log: run.log,
    logLines: run.log.length,
    viewer: viewerResult,
    ...info,
  };
  delete result.error;
  if (problems.length > 0) result.error = problems.join("; ");
  return result;
}

// Leaves the view on the units for the screenshot.
function finish(ctx, done, viewerResult, info) {
  const { worker, status, statusTimer, run } = ctx;
  run.record?.end(done?.error ? "crash" : "ended");
  const ended = judgedRun(done, info.options);
  clearInterval(statusTimer);
  run.live?.stop();
  run.ui?.stop();
  worker.terminate();
  run.viewer?.fitUnits();
  const checked = ctx.harness?.report(ctx, info, viewerResult) ?? [];
  run.hud?.stop();
  const verdict = ended?.sync?.checked === false ? "ended (sync not checked)" : "sync ok";
  status.textContent = `done: ${ended?.error ?? (ended?.stoppedEarly ? "measured" : verdict)}`;
  if (run.live && ended?.error) {
    status.textContent = `engine stopped: ${ended.error}`;
    logButton(document.body, run.log);
  }
  return combine(ended, run, viewerResult, info, checked);
}

const screenNow = () => ({
  coarse: matchMedia("(pointer: coarse)").matches,
  width: innerWidth,
  height: innerHeight,
});

// A live battle on a phone has its own few panels.
const panelFilesOf = (request) =>
  panelsOf({ live: Boolean(request.spectate), phone: layoutOf(screenNow()) === "phone" });

// A touch screen lowers the default preset (ui/phone-defaults.mjs).
function qualityPreset(name, coarse = matchMedia("(pointer: coarse)").matches) {
  if (name !== null && !isPreset(name)) throw new Error(`quality: no preset named ${name}`);
  const chosen = name ?? startPreset(coarse, DEFAULT_PRESET);
  return { name: chosen, quality: preset(chosen) };
}

// globalThis.skirmish: the checks' handle for scripts.
function startSkirmishInput(run, page, viewer, engine, options) {
  const { buffer } = engine.memory;
  const play = startPlay({
    viewer,
    channel: new CommandChannel(buffer, engine.commands),
    answers: new AnswerChannel(buffer, engine.answers),
    canvas: page.canvas,
    read: run.reads.read,
    mapMetal: run.mapMetal.promise,
    ui: options.luaUI === "barui" ? new UiChannelReader(buffer, engine.ui) : null,
    minimap: run.hud?.minimap ?? null,
    touch: false, // the interface's own touch camera has the fingers
  });
  run.skirmish = play.skirmish;
  globalThis.skirmish = run.skirmish;
}

// LuaUI's data source runs beside BAR's panels, and is asked through their channel; its long
// answers once the load is over.
function replayGameData(run, engine) {
  if (!run.panels) return null;
  const answers = new AnswerChannel(engine.memory.buffer, engine.answers);
  const source = createDataSource({ channel: run.panels.channel, answers });
  return createGameData(source, { ready: until(() => loadOver(run.viewer, Boolean(run.live))) });
}

function startReplayOverlays(run, page, viewer, read, engine) {
  run.gameData = replayGameData(run, engine);
  run.overlays = startOverlays({
    mode: "replay",
    viewer,
    canvas: page.canvas,
    read,
    mapMetal: run.mapMetal.promise,
    gameData: run.gameData,
    openingFrames: OPENING_FRAMES,
  });
}

async function drawAndMeasure(run, page, reader, options, info, engine, harness) {
  const { name: qualityName, quality } = qualityPreset(options.quality);
  const step = (name) => setupStep(run.measured, name);
  step("viewer");
  const { viewer, adapter, gpu, gpuErrors, choice, gpuFailure } = await createViewer(
    page.canvas,
    reader,
    {
      samples: quality.samples,
      started: run.rendering,
      onLost: (lost) => {
        info.lost = lost;
        console.warn(lostMessage(lost));
        showPageProblem(new PageProblem("gpuLost"));
      },
    },
  );
  run.rendererNotice = rendererNotice(choice, options.rendererChoice);
  run.qualityName = qualityName;
  info.renderer = { ...choice, gpuFailure };
  run.renderer = { choice, setting: options.rendererChoice, adapter, gpu };
  viewer.setQuality(quality);
  run.resolution = renderResolution(viewer, new URLSearchParams(location.search));
  run.viewer = viewer;
  markFirstPicture(run.phases, viewer, {
    onPicture: (ms) => trackEngineLoaded(ms, loadTimeline(run.phases), run.loadBytes()),
  });
  page.debug?.attachViewer(viewer, { adapter, choice, gpu });
  Object.assign(info, { adapter, gpu, devicePixelRatio, bc: viewer.supportsBc, gpuErrors });
  viewer.showPieces = options.pieces;
  viewer.showShots = options.shots;
  viewer.showFeatures = options.features;
  viewer.showBars = options.bars;
  viewer.showIcons = options.icons;
  viewer.showBuilds = options.builds;
  if (options.viewAllyTeam >= 0) viewer.requestView(options.viewAllyTeam);
  run.reads = pageReads(viewer, engine.gameFiles);
  const { read } = run.reads;
  if (run.liveChat) readChatStrings(run, read);
  if (options.models) enableModels(viewer, run.reads, { bc: options.bc });
  if (options.icons) viewer.enableIcons(iconAssets(read));
  enableDecals(viewer, read, { bc: options.bc });
  run.mapMetal = createMapMetal();
  const { levels, ...texture } = await loadMapTexture(viewer, {
    ...options,
    metal: run.mapMetal,
    stored: run.mapStored,
    step,
  }).catch((e) => ({
    error: `${e}`,
  }));
  info.mapTexture = texture;
  if (options.hud)
    run.hud = mountHud(document.body, viewer, {
      read,
      canvas: page.canvas,
      select: !options.skirmish, // a skirmish's selection is a feature (skirmish/play.mjs)
      unitView: options.luaUI !== "barui", // BAR's info panel shows the selection
    });
  if (options.luaUI === "barui" && !options.skirmish)
    run.panels = startReplayPanels({
      viewer,
      memory: engine.memory,
      engine,
      canvas: page.canvas,
      read,
      uiContext: () => run.ui?.ui.ctx,
      onPause: (pause) => run.live?.pause(pause),
      onServerFrame: (frame) => run.live?.serverFrame(frame),
      onGameOver: () => run.live?.gameOver(),
      onMusic: (stream) => run.ui?.sound?.music.set(stream),
    });
  if (run.hud && !options.skirmish) startReplayOverlays(run, page, viewer, read, engine);
  run.cameraKeys = options.skirmish ? PLAY_CAMERA_KEYS : CAMERA_KEYS;
  viewer.cameraKeys = run.cameraKeys;
  step("interface");
  if (run.hud) await mountUi(run, page, info);
  if (run.panels) {
    if (run.ui && showsBarPlayers(run.panelFiles)) leavePlayersToBar(run.ui.ui.ctx);
    globalThis.panels = run.panels.host.part("barui"); // for scripts: pictures(), labels(), report()
  }
  step("skirmish input");
  if (options.skirmish) startSkirmishInput(run, page, viewer, engine, options);
  if (options.select.length > 0) {
    viewer.setSelection(options.select);
    run.hud?.select(options.select);
  }
  step("checks");
  if (!harness) return run.measured;
  return harness.measure({ viewer, reader, run, source: { ...engine, minimap: levels } });
}

// A spectator's line is told from the engine's own by its sender: a spectator in the engine's
// player table now, or ourselves (our client script names no one else).
function feedLiveChat(run, handover) {
  const script = handover?.script;
  const self = nameIn(handover);
  run.self = self;
  run.liveChat = [];
  run.logListeners ??= [];
  run.logListeners.push((lines) => {
    const spectators = spectatorNames(script, run.viewer?.players?.(), self);
    const said = lines
      .map((line) => liveChatLine(line, spectators, run.viewer?.units.frame ?? 0))
      .filter(Boolean);
    if (said.length === 0) return;
    run.liveChat.push(...said);
    showLiveChat(run);
  });
}

function showLiveChat(run) {
  run.shownChat = run.liveChat.map((line) => inWords(line, run.chatStrings));
  run.ui?.live.setChat(run.shownChat);
}

async function readChatStrings(run, read) {
  run.chatStrings = await readGameJson(read, NOTICE_STRINGS);
  showLiveChat(run);
}

// Waits for the replay's length (the worker's first progress report). A seek back restarts
// the page at that frame.
async function mountUi(run, page, info) {
  await until(() => run.lastFrame > 0, LAST_FRAME_WAIT_MS);
  run.ui = mountEngineUi({
    viewer: run.viewer,
    hud: run.hud,
    canvas: page.canvas,
    cameraKeys: run.cameraKeys,
    read: run.reads.read,
    // a live battle's line ends at the battle's frame now, which the engine catches up to
    lastFrame: run.live ? () => run.liveBar?.liveFrame ?? 0 : () => run.lastFrame ?? 0,
    ends: heldAtEnd({ ...run, skirmish: info.options.skirmish }),
    replay: run.replayFile,
    restart: (frame) => location.assign(linkTo(location.href, { frame, camera: null })),
    sound: new URLSearchParams(location.search).get("sound") !== "0", // sound=0: none
    sendMusic: (line) => run.panels?.channel.uiInput([line]),
    quality: viewerQuality(run.viewer, new URLSearchParams(location.search), () => run.qualityName),
    about: aboutSources(run),
    engineData: Boolean(run.gameData),
    renderer: rendererOption(run.renderer.setting, run.renderer.choice),
    resolution: run.resolution,
    helpMode: run.live || info.options.skirmish ? null : info.options.help,
    liveBar: run.live
      ? {
          text: () => run.liveBar?.short ?? "",
          title: () => run.liveBar?.full ?? "",
          settled: () => run.liveBar?.live ?? true,
        }
      : null,
    // no typing line with luaui=stub
    say:
      run.liveChat && run.panels
        ? (text) => run.panels.channel.action([sayLine(text, "spectators")])
        : null,
    // the frame rate window's ping is ours
    self: run.self ?? null,
  });
  if (run.rendererNotice) run.ui.ui.toasts.show(run.rendererNotice);
  if (run.liveChat) showLiveChat(run);
  run.ui.side.then((side) => {
    info.replayFile = side;
  });
  globalThis.ui = {
    viewer: run.viewer,
    hud: run.hud,
    ui: run.ui.ui,
    transport: run.ui.transport,
    sound: run.ui.sound,
    pageReads: run.reads.stats, // the game's files read without the engine (null: none)
    engineBytes: () => run.engineBytes?.(),
    sleepCounts: () => run.sleepSwitch?.counts(), // sleeps skipped and taken (null: no switch)
    stats: () => run.ui.live.result(),
    log: run.log, // the tours keep these
    // null: BAR's panel is the chat
    get liveChat() {
      return run.liveChat ? (run.shownChat ?? []) : null;
    },
  };
}

function aboutSources(run) {
  let replay = null;
  run.replayFile
    .then((bytes) => {
      replay = engineReplayInfo(bytes);
    })
    .catch((e) => console.warn(`[viewer] replay file not understood: ${e?.message ?? e}`));
  const { choice, adapter } = run.renderer;
  return {
    snapshot: engineSnapshot({
      viewer: run.viewer,
      renderer: run.renderer,
      replay: () => replay,
      lastFrame: () => run.lastFrame ?? 0,
    }),
    rendererLabel: rendererLabel(choice, adapter),
  };
}

// options.deadlineSeconds: report after that long however far the run got, so a stuck run
// still reports. harness: a test page's checks (tests/browser/pages/viewer/harness.mjs) or null.
export async function startViewer(manifestUrl, page, options, request = {}, harness = null) {
  const { status } = page;
  // an index lookup failure ends the start here
  if (request.index) request = { ...request, info: await requestInfo(request) };
  const worker = makeSimWorker();
  const run = { log: [], phases: [], status: "starting", viewer: null, measured: {} };
  run.frames = request.frames;
  run.handover = request.handover;
  run.desynced = desyncNotice(() => run.ui?.ui.toasts);
  run.panelFiles = panelFilesOf(request);
  run.loadScreen = mountLoadScreen(document.body, headingOfReplay(request.info), {
    ways: [{ label: "Try again", run: () => location.reload() }],
    filesKept: request.filesKept,
  });
  status.textContent = "";
  if (request.spectate) {
    run.live = startLiveWatch(location.href, document.body);
    run.sync = watchSync(document.body, {
      name: nameOfGame(request.handover),
      leave: null,
      game: () => ({
        arch: request.arch,
        manifest: manifestUrl,
        battle: request.handover?.battle,
        log: run.log,
        names: namesOf(run),
      }),
    });
    run.onLog = reportConnect(run.live.online, run.sync.lines);
    run.engineWatch = createEngineWatch();
    watchHandoverPing(request.handover, () => run.viewer?.players?.()); // for the page's life
    run.live.battle().then((battle) => run.loadScreen?.heading(headingOfBattle(battle)));
    feedLiveChat(run, request.handover);
    if (request.handover) run.record = keepWatched(run, request.handover);
  }
  const ctx = { worker, status, page, statusTimer: showStatus(status, run), run, reader: null };
  ctx.harness = harness;
  harness?.start(ctx);
  const info = { options };
  const late = deadline(options.deadlineSeconds, run);
  const watched = watchWorker(worker, run);
  run.removeBackdrop = mapBackdrop(page.canvas, request);
  // Started with the engine: the device and the pipelines are ready when it is.
  if (options.draw)
    run.rendering = startRendering(page.canvas, options.renderer, {
      samples: qualityPreset(options.quality).quality.samples,
      models: options.models,
    });
  worker.postMessage({
    manifest: manifestUrl,
    ...request,
    defaultSettings: { ...phoneBarSettings(screenNow()), ...viewerSettings(options) },
    luaUI: options.luaUI,
    uiOptions: options.skirmish ? undefined : { panels: run.panelFiles },
    skirmish: options.skirmish,
    background: options.background,
  });
  run.replayFile = replayFileBytes(manifestUrl, request).catch((e) => {
    console.warn(`[viewer] replay file not read: ${e?.message ?? e}`);
    return null;
  });
  const ended = await Promise.race([
    playAndDraw(ctx, watched, options, info),
    late,
    ...(options.draw ? [undrawable(run, worker)] : []),
  ]);
  if (ended.result) return ended.result;
  return finish(ctx, ended, run.viewer ? run.measured : null, info);
}

// The run's end where nothing can draw it.
async function undrawable(run, worker) {
  const why = await rendererMissing(run.rendering, stopUndrawn(worker, run));
  return { error: `viewer: ${why}`, cannotDraw: why };
}

async function playAndDraw(ctx, { engineReady, done }, options, info) {
  const { run } = ctx;
  const engine = await Promise.race([engineReady, done.then(() => null)]);
  if (engine === null) return { result: finish(ctx, await done, null, info) };
  const { reader, address, commands, answers, ui } = await openInterface(
    engine.memory,
    engine.renderInterface,
  );
  ctx.reader = reader;
  ctx.address = address;
  run.published = () => reader.publishCount;
  run.gameFrame = gameClock(reader);
  run.engineBytes = () => engine.memory.buffer.byteLength;
  run.sleepSwitch = sleepSwitch(engine.memory, engine.sleepControl);
  if (options.speed > 0) reader.writePlayback({ speed: options.speed, paused: false });
  const measured = options.draw
    ? drawAndMeasure(
        run,
        ctx.page,
        reader,
        options,
        info,
        { memory: engine.memory, address, commands, answers, ui, gameFiles: engine.gameFiles },
        ctx.harness,
      ).catch((e) => {
        run.loadFailed(errorText(e));
        return { error: `viewer: ${errorText(e)}` };
      })
    : Promise.resolve(null);
  if (ctx.harness?.stopWhenMeasured)
    return { result: finish(ctx, { stoppedEarly: true }, await measured, info) };
  const ended = await done;
  return { result: finish(ctx, ended, await measuredAfterEnd(measured, run), info) };
}
