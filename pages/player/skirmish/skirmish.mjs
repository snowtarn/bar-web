// A skirmish in the page: the worker runs the game, the renderer draws it with BAR's admitted
// panels, the features take input, and the end screen closes it. Also runs network games.

import {
  AnswerChannel,
  CommandChannel,
  preset,
  UiChannelReader,
} from "../../../renderer/ts/scene/dist/index.js";
import { finerModelsAt } from "../../shared/finer-models.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { browserStorage } from "../../shared/storage.mjs";
import { clock } from "../../ui/clock.mjs";
import { noteStep, sampling, tellGameTime, track } from "../../usage/track.mjs";
import { startOfBarConfig, watchBarConfig } from "../barui/bar-config.mjs";
import { startQuality } from "../barui/option-settings.mjs";
import { resetPageSettings } from "../barui/reset-settings.mjs";
import { mirrorToWindow } from "../barui/window-mirror.mjs";
import { unlessResumed } from "../early/early-ahead.mjs";
import { isEarlySetup } from "../early/early-answers.mjs";
import { beginEarly, withEarly } from "../early/early-run.mjs";
import { createDataSource } from "../features/data-source.mjs";
import { inputSettings } from "../features/input-settings.mjs";
import { createMapMetal } from "../features/map-metal.mjs";
import { minimapSettings as minimapSettingsOf } from "../features/minimap-size-model.mjs";
import { sharedRangeSettings } from "../features/range-settings.mjs";
import { gameClock, keepGame } from "../history/game-log.mjs";
import { gameStore } from "../history/game-store.mjs";
import { installCensus } from "../memory/census.mjs";
import { watchMemory } from "../memory/memory-watch.mjs";
import { errorText } from "../replay/error-text.mjs";
import { loadMemory } from "../replay/load-memory.mjs";
import { makeSimWorker } from "../replay/make-sim-worker.mjs";
import { mountSound } from "../sound/mount-sound.mjs";
import { watchHandoverPing } from "../spectate/game-ping.mjs";
import { framedLobby, reportConnect } from "../spectate/handover.mjs";
import { nameOfGame, playerNameOf, watchSync } from "../spectate/sync-warning.mjs";
import { spectatorNames } from "../ui/engine-chat.mjs";
import { mountLoadRoom, reportingLoad } from "../ui/load-room.mjs";
import { mountLoadScreen } from "../ui/load-screen.mjs";
import { MENU_BUTTONS } from "../ui/phone-defaults.mjs";
import { focusClear } from "../viewer/clear-view.mjs";
import { createViewer, startRendering } from "../viewer/create-viewer.mjs";
import { deadline } from "../viewer/deadline.mjs";
import { finerModels } from "../viewer/finer-models.mjs";
import { markFirstPicture } from "../viewer/first-picture.mjs";
import { mountHud } from "../viewer/hud.mjs";
import { endLoadScreen } from "../viewer/load-end.mjs";
import { loadTimeline, markOnce, snapshotUse } from "../viewer/load-timeline.mjs";
import { showMapBackdrop } from "../viewer/map-backdrop.mjs";
import { loadMapTexture } from "../viewer/map-texture.mjs";
import { enableDecals, enableModels, iconAssets } from "../viewer/model-assets.mjs";
import { pageReads } from "../viewer/page-reads.mjs";
import { rendererMissing, stopUndrawn } from "../viewer/renderer-missing.mjs";
import { checkOrder } from "../viewer/skirmish-check.mjs";
import { sleepSwitch } from "../viewer/sleep-switch.mjs";
import { namesOf, openInterface, watchWorker } from "../viewer/viewer.mjs";
import { until } from "../viewer/waits.mjs";
import { profileAndScale } from "../watch/device.mjs";
import { watchCatchUp } from "./catch-up.mjs";
import { pauseAtEnd } from "./end-pause.mjs";
import { showEndScreen, standingLines } from "./end-screen.mjs";
import { watchFirsts } from "./first-actions.mjs";
import { mountFrameInfo } from "./frame-info.mjs";
import { CONNECTION_LOST } from "./game-failure.mjs";
import { outcome, standings } from "./game-result.mjs";
import { graphicsLost } from "./graphics-lost.mjs";
import { afterLastBlast } from "./last-blast.mjs";
import { gameAtStake, guardLeaving } from "./leave-guard.mjs";
import { headingOfRoom, headingOfSetup } from "./load-heading.mjs";
import { loadingPicture } from "./maps.mjs";
import {
  backLabel,
  backToRoom,
  leaveNetGame,
  netHeading,
  onceBegun,
  sideOfPlayer,
} from "./net-game.mjs";
import { runsCheck } from "./options.mjs";
import { startPlay } from "./play.mjs";
import { hostEnded, playedOut } from "./room-end.mjs";
import { battleOutlines, PLAYER_ALLY_TEAM, PLAYER_TEAM, startOutlines } from "./setup.mjs";
import { bottomOfLabels, mountSpeedControl } from "./speed-control.mjs";
import { isDuel, teamNames } from "./team-names.mjs";
import {
  gameSeconds,
  trackEarlyMap,
  trackEnd,
  trackHandedOver,
  trackLoaded,
  trackProgress,
  trackStart,
} from "./usage-events.mjs";
import { barDefaults, presetNow, screenNow, workerRequest } from "./worker-request.mjs";

const STATUS_MS = 250;
const OUTCOME_MS = 500;
const COMMANDER_VIEW = 450; // elmos the camera spans over the commander at the start

function showLoading(status, run) {
  return setInterval(() => {
    if (!run.viewer) return;
    if (markOnce(run.phases, "shown")) noteStep("placing");
    endLoadScreen(run);
    status.textContent = "";
  }, STATUS_MS);
}

async function drawGame(page, reader, engine, run, allyTeam) {
  const quality = startQuality(run.barStart.config, presetNow());
  const { viewer, gpu } = await createViewer(page.canvas, reader, {
    samples: preset(quality).samples,
    started: run.rendering,
    onLost: run.onGpuLost,
  });
  const finer = finerModels(fetch, finerModelsAt(await readSite(location.href)));
  const setQuality = (name) => {
    viewer.setQuality(preset(name));
    void finer.qualityIs(name, viewer);
  };
  setQuality(quality);
  // the quality preset stays BAR's graphics setting's, see barConfig
  const device = profileAndScale(viewer, gpu, new URLSearchParams(location.search));
  viewer.requestView(allyTeam); // the team tables are not read yet
  const reads = pageReads(viewer, engine.gameFiles, { mapStored: run.mapStored });
  enableModels(viewer, reads, { finer });
  viewer.enableIcons(iconAssets(reads.read));
  enableDecals(viewer, reads.read, { bc: true });
  const metal = createMapMetal();
  loadMapTexture(viewer, { bc: true, metal, stored: run.mapStored }).catch((e) =>
    console.warn(`[skirmish] map texture: ${e}`),
  );
  return { viewer, setQuality, read: reads.read, mapMetal: metal.promise, device };
}

async function lookAtCommander(viewer, team) {
  const own = () => viewer.units.ids().find((id) => viewer.units.team(id) === team);
  await until(() => own() !== undefined);
  focusClear(viewer, viewer.units.position(own()), COMMANDER_VIEW);
}

function gameOutcome(viewer, team) {
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      const result = outcome(viewer.teams, viewer.teamStates(), team);
      if (!result) return;
      clearInterval(timer);
      resolve(result);
    }, OUTCOME_MS);
  });
}

function standingsOf({ viewer, setup }) {
  if (!viewer || !setup?.ais || isDuel(setup)) return [];
  return standingLines(standings(viewer.teams, viewer.teamStates()), teamNames(setup));
}

// Leaves the page for another address. A page in another website's frame does it its own way.
const goTo = (address) => location.assign(address);

// A network game goes back to its room, which keeps us after the game.
function endChoices(run) {
  if (roomBack(run)) return { playAgain: () => quitToRoom(run), againLabel: backLabel() };
  return {
    playAgain: () => run.go(run.record?.again ?? location.href),
    newGame: run.record && (() => run.go(run.record.fresh)),
  };
}

// A game of one's own has an address that shows it as a past game: the same choices start anew.
function playAgain({ record, go = goTo }) {
  if (record?.again) go(record.again);
  else location.reload();
}

// A room's host starts again from the room, since its friends' games ended with its own.
function failedWays(game) {
  const again = { label: "Try again", run: () => playAgain(game) };
  if (game.wayOut) return game.net ? [again, game.wayOut] : [game.wayOut];
  return [again, { label: "Back to Play", run: () => (game.go ?? goTo)(location.pathname) }];
}

// The engine's frame, not the drawn one: a hidden tab draws nothing while its game goes on.
const frameOf = (run) => run.gameFrame?.() ?? 0;

const runAtStake = (run) =>
  gameAtStake({ frame: frameOf(run), finished: run.finished, leaving: run.leaving });

const PLAYED_OUT = new Set(["won", "lost"]); // the others show no last blast

function ended(run, result) {
  const frame = frameOf(run);
  run.finished = true;
  trackEnd(result, frame);
  run.record?.end(keptAs(result, run.net));
  const card = {
    result,
    lines: standingsOf(run),
    time: clock(frame),
    ...endChoices(run),
    replaysHref: run.home,
  };
  const show = () => {
    pauseAtEnd(run);
    showEndScreen(document.body, card);
  };
  if (PLAYED_OUT.has(result)) afterLastBlast(show);
  else show();
  return { outcome: result, frame };
}

// The end screen's result in the words of the game's record. Our own engine ends by BAR's Quit.
function keptAs(result, net) {
  if (result === "host-ended") return "host-left";
  return result === "ended" && !net ? "quit" : result;
}

function keepRecord(run, { facts, onEnd = () => {}, ...addresses }, engine) {
  const now = () => ({
    frame: frameOf(run),
    desync: Boolean(run.sync?.error()),
  });
  const kept = keepGame(gameStore(), { ...facts, engine }, now);
  run.logListeners ??= [];
  run.logListeners.push(kept.lines);
  const end = (result) => {
    onEnd();
    return kept.end(result);
  };
  return { ...addresses, end };
}

function roomBack(run) {
  return run.backToRoom ?? (run.net ? () => run.net.online.back() : null);
}

function quitToRoom(run) {
  run.leaving = true;
  const engine = { channel: run.channel, engineDone: run.engineDone };
  if (run.net && !run.net.byLink) return leaveNetGame(run.net, engine);
  return backToRoom(roomBack(run), engine);
}

function quitGame(run) {
  run.leaving = true;
  run.record?.end("quit");
  if (roomBack(run)) return quitToRoom(run);
  return run.go(run.home ?? location.pathname);
}

// Loaded only when the address asks for a check.
const pageChecks = () => import("../../../tests/browser/pages/skirmish-checks/page-checks.mjs");

function askSpeed(run, reader, speed) {
  if (!(speed > 0)) return;
  if (run.net) console.warn("[skirmish] speed= is not applied to a game on another server");
  else reader.writePlayback({ speed, paused: false });
}

async function play(run, page, worker, options) {
  const engine = await worker.engineReady;
  const { reader, commands, answers, ui } = await openInterface(
    engine.memory,
    engine.renderInterface,
  );
  askSpeed(run, reader, options.speed);
  run.memory = engine.memory;
  run.published = () => reader.publishCount;
  run.gameFrame = gameClock(reader);
  if (run.net)
    run.catchUp = watchCatchUp(
      sleepSwitch(engine.memory, engine.sleepControl),
      page.status,
      () => run.viewer?.units.frame ?? 0,
      1000,
      { onCaughtUp: (seconds) => track("catch_up", { seconds }) },
    );
  const early = run.early?.settle() ?? false;
  const channel = new CommandChannel(engine.memory.buffer, commands);
  const answerChannel = new AnswerChannel(engine.memory.buffer, answers);
  const source = createDataSource({ channel, answers: answerChannel });
  run.channel = channel;
  const side = run.net
    ? await sideOfPlayer(source)
    : { team: PLAYER_TEAM, allyTeam: PLAYER_ALLY_TEAM };
  run.team = side.team;
  const { viewer, setQuality, read, mapMetal, device } = await drawGame(
    page,
    reader,
    engine,
    run,
    side.allyTeam,
  );
  run.viewer = viewer;
  run.device = device;
  markFirstPicture(run.phases, viewer, {
    onPicture: (ms) =>
      trackLoaded(ms, loadTimeline(run.phases), run.loadBytes?.(), snapshotUse(run.phases)),
  });
  // the minimap alone, BAR's info panel shows the selection
  run.hud = mountHud(document.body, viewer, {
    read,
    canvas: page.canvas,
    select: false,
    unitView: false,
  });
  run.sound = mountSound(viewer, {
    read,
    phone: false,
    sendMusic: (line) => channel.uiInput([line]),
  });
  run.frameInfo = mountFrameInfo({
    root: document.body,
    viewer,
    // our ping, shown in the frame rate window
    self: () => (run.net ? playerNameOf(run.net.request.handover?.script ?? "") : null),
  });
  const ranges = sharedRangeSettings();
  const minimapSettings = minimapSettingsOf();
  run.barConfig = watchBarConfig({
    target: {
      sound: run.sound,
      ranges,
      frameInfo: run.frameInfo,
      minimap: minimapSettings,
      minimapPanel: run.hud.minimap,
      input: inputSettings,
      viewer,
      quality: setQuality,
      reset: () => resetPageSettings({ ranges, sound: run.sound }),
    },
    start: run.barStart,
  });
  mirrorToWindow({
    ranges,
    sound: run.sound,
    frameInfo: run.frameInfo,
    send: (line) => channel.uiInput([line]),
  });
  run.uiReader = new UiChannelReader(engine.memory.buffer, ui);
  run.play = startPlay({
    viewer,
    channel,
    answers: answerChannel,
    source,
    playerTeam: run.team,
    canvas: page.canvas,
    read,
    mapMetal,
    ui: run.uiReader,
    showUiStats: options.uiStats,
    minimap: run.hud.minimap,
    minimapSettings,
    frameInfo: run.frameInfo,
    onMusic: (stream) => run.sound.music.set(stream),
    onQuit: () => quitGame(run),
    startOutlines: run.setup
      ? startOutlines(run.setup)
      : battleOutlines(run.net?.online?.game?.battle),
    chat: chatOf(run),
    keepView: early,
  });
  if (early) await handOver(run, source);
  globalThis.skirmish = run.play.skirmish;
  run.speed = speedControlOf(run, viewer);
  run.onPlaying?.(run);
  // for scripts
  globalThis.ui = {
    viewer,
    hud: run.hud,
    sound: run.sound,
    phases: run.phases,
    log: run.log,
    team: run.team,
    leave: run.net ? () => quitGame(run) : null,
    quit: () => quitGame(run),
    checkOrder: run.net
      ? () => checkOrder({ viewer, hud: run.hud, skirmish: run.play.skirmish, team: run.team })
      : null,
    checkPlace: async () =>
      (await pageChecks()).checkPlace({
        viewer,
        host: run.play.host,
        canvas: page.canvas,
        team: run.team,
      }),
  };
  if (options.playFrames > 0 && !runsCheck(options)) {
    lookAtCommander(viewer, run.team); // not awaited, a game that never starts has no commander
    return (await pageChecks()).framesPlayed(() => viewer.units.frame, options.playFrames);
  }
  if (options.placeCheck) run.place = await globalThis.ui.checkPlace();
  if (run.place && !run.place.ok && options.stopWhenChecked)
    return { checked: true, played: viewer.units.frame }; // no commander of ours to look at
  await lookAtCommander(viewer, run.team);
  run.stopFirsts = watchFirsts({
    viewer,
    host: run.play.host,
    team: run.team,
    seconds: () => gameSeconds(frameOf(run)),
  });
  if (runsCheck(options))
    await (await pageChecks()).runChecks(run, {
      viewer,
      channel,
      options,
      canvas: page.canvas,
      chat: chatOf(run),
    });
  if (options.stopWhenChecked && runsCheck(options))
    return { checked: true, played: viewer.units.frame };
  return ended(run, await gameOutcome(viewer, run.team));
}

// The start chosen on the early map goes to the engine, and the game's own picture shows.
function handOver({ early, viewer, play }, source) {
  return early.handOver({
    viewer,
    query: async (request) => JSON.parse(await source.request(request)),
    cardShown: () => play.host.part("start-placing")?.report().phase,
  });
}

// The map before the engine has loaded, where the page can: a game of one's own that waits for
// the player's start.
function earlyMapOf(run, { hostRoom, net, setup, readEarly }, options) {
  if (!options.early || options.autoReady || runsCheck(options)) return null;
  if (net || hostRoom || !isEarlySetup(setup)) return null;
  const { rendering, loadScreen, phases } = run;
  const lastMs = loadMemory(browserStorage(), location.pathname).last();
  const quality = startQuality(run.barStart.config, presetNow());
  const told = {
    read: unlessResumed(readEarly, run.snapshotThere),
    onShown: () => trackEarlyMap(),
    onHandedOver: (choice) => trackHandedOver(choice),
  };
  return beginEarly({ setup, rendering, quality, lastMs }, { loadScreen, phases, ...told });
}

// Only for a local game on a computer. A phone's menu pauses, a server sets a network game's speed.
function speedControlOf(run, viewer) {
  if (run.net || screenNow().coarse) return null;
  const barui = () => run.play.host.part("barui");
  return mountSpeedControl({
    root: document.body,
    viewer,
    below: () => bottomOfLabels(barui()?.labels() ?? [], MENU_BUTTONS),
    frameInfo: run.frameInfo,
  });
}

function unitsByTeam(viewer) {
  const counts = {};
  for (const id of viewer?.units.ids() ?? []) {
    const team = viewer.units.team(id);
    counts[team] = (counts[team] ?? 0) + 1;
  }
  return counts;
}

function resultOf(run, end) {
  return {
    ...end,
    phases: run.phases,
    firstPictureMs: run.phases.find((p) => p.phase === "first-picture")?.atMs ?? null,
    order: run.order ?? null,
    actions: run.actions ?? null,
    data: run.data ?? null,
    chat: run.chatCheck ?? null,
    barb: run.barb ?? null,
    place: run.place ?? null,
    coverage: run.coverage ?? null,
    ui: run.ui ?? null,
    keys: run.keys ?? null,
    features: run.play?.host.report() ?? null,
    scenario: run.scenario?.id ?? null,
    net: run.net
      ? { ai: run.net.ai, team: run.team ?? null, desync: run.sync?.error() ?? null }
      : null,
    frame: run.viewer?.units.frame ?? null,
    unitsByTeam: unitsByTeam(run.viewer),
    arch: run.arch,
    maxUnits: run.setup?.maxUnits ?? null,
    linearMemoryBytes: run.memory?.buffer.byteLength ?? null,
    memory: run.memoryWatch?.report() ?? null,
    log: run.log.slice(-200),
  };
}

// Spectators come from the engine's player table, as our client start script names only us.
function chatOf(run) {
  run.logListeners ??= [];
  return {
    listen(listener) {
      run.logListeners.push(listener);
      return () => run.logListeners.splice(run.logListeners.indexOf(listener), 1);
    },
    get spectators() {
      return spectatorNames(run.net?.request.handover?.script, run.viewer?.players?.());
    },
  };
}

function watchNetSync(run, manifest) {
  run.sync = watchSync(document.body, {
    name: nameOfGame(run.net.request.handover),
    leave: () => quitGame(run),
    game: () => ({
      arch: run.arch,
      manifest,
      battle: run.net.request.handover?.battle,
      log: run.log,
      names: namesOf(run),
    }),
  });
  run.onLog = reportConnect(run.net.online, run.sync.lines);
}

// For a game on BAR's server, the engine stopping is a disconnect.
function engineStopped(run, done) {
  if (run.net) track("disconnect", { kind: "game" });
  if (!done?.error) return ended(run, "ended");
  return { error: done.error, reason: done.reason, host: done.host };
}

async function connectionLost(run) {
  await new Promise((resolve) => {
    run.onSocketClosed = resolve;
  });
  await playedOut(() => run.published?.());
  if (run.finished) return new Promise(() => {}); // the race is settled
  return { error: CONNECTION_LOST };
}

function hostGone(run) {
  if (run.finished) return new Promise(() => {}); // the race is settled
  return ended(run, "host-ended");
}

// A friend's page has no setup of its own, so the heading comes from the room.
function roomHeading(screen, room) {
  if (room?.members) screen.heading(headingOfRoom(room));
}

function watchRunMemory(run) {
  return watchMemory({
    memory: () => run.memory,
    viewer: () => run.viewer,
    census: installCensus(globalThis),
    workerCensus: () => run.workerCensus ?? null,
    jsHeap: () => globalThis.performance?.memory?.usedJSHeapSize,
  });
}

// The reporter's heartbeat, once a minute.
function sampleProgress(run) {
  return sampling(() => {
    const frame = frameOf(run);
    if (frame > 0 && !run.finished)
      trackProgress(frame, run.sync?.error() != null, run.memory?.buffer.byteLength);
  });
}

export async function startSkirmish(manifestUrl, page, options, game) {
  const worker = game.worker ?? makeSimWorker();
  const run = {
    barStart: startOfBarConfig(undefined, undefined, await barDefaults()),
    log: [],
    phases: [],
    status: "starting",
    viewer: null,
    home: game.home,
    scenario: game.setup?.scenario ?? null,
    setup: game.setup,
    net: game.net ?? null,
    backToRoom: game.backToRoom ?? null,
    arch: game.arch ?? null,
    record: null,
    go: game.go ?? goTo,
    onPlaying: game.onPlaying,
    loadScreen: mountLoadScreen(
      document.body,
      game.net ? netHeading(game.net) : headingOfSetup(game.setup),
      { ways: failedWays(game), filesKept: game.filesKept },
    ),
  };
  // a room's game shows its people and chat while loading, and reports load progress to the room
  const lobby = run.net || run.backToRoom ? framedLobby() : null;
  if (lobby) mountLoadRoom(run.loadScreen.slot, lobby, { onProgress: () => run.loadMoved?.() });
  if (lobby && run.net?.byLink) {
    roomHeading(run.loadScreen, lobby.room());
    run.friendRoom = () => lobby.room();
  }
  if (lobby?.setLoading) run.loadScreen = reportingLoad(run.loadScreen, lobby.setLoading);
  const picture = loadingPicture(game.thumbs, game);
  if (picture) run.removeBackdrop = showMapBackdrop(page.canvas, picture);
  run.handover = run.net?.request.handover;
  if (run.net) watchNetSync(run, manifestUrl);
  const stopPing = watchHandoverPing(run.net?.request.handover, () => run.viewer?.players?.());
  if (options.memory) {
    run.memoryWatch = watchRunMemory(run);
    // for tests/browser/src/memory-run.ts
    globalThis.pageMemory = (from) => run.memoryWatch.report(from);
  }
  trackStart(game, manifestUrl);
  if (game.record)
    run.record = game.record.facts ? keepRecord(run, game.record, game.version) : game.record;
  const stopSamples = sampleProgress(run);
  tellGameTime(() => (run.finished ? null : gameSeconds(frameOf(run))));
  const stopBegun = game.onBegun ? onceBegun(() => frameOf(run), game.onBegun) : () => {};
  const asks = !game.leavesFreely && !runsCheck(options);
  const stopGuard = asks ? guardLeaving(() => runAtStake(run)) : () => {};
  const watched = watchWorker(worker, run);
  run.engineDone = watched.done;
  const loading = showLoading(page.status, run);
  // Started with the engine, so that a browser that cannot draw is told before the load.
  run.rendering = startRendering(page.canvas, options.renderer, {
    samples: preset(presetNow()).samples,
    models: true,
  });
  worker.postMessage(workerRequest(manifestUrl, options, game, run.barStart));
  run.early = earlyMapOf(run, game, options);
  if (run.early) run.loadScreen = withEarly(run.loadScreen, run.early);
  globalThis.early = run.early; // for scripts
  const gpuLost = graphicsLost(run, () => worker.terminate());
  const cannotDraw = rendererMissing(run.rendering, stopUndrawn(worker, run));
  const stopped = watched.done.then((done) => engineStopped(run, done));
  const end = await Promise.race([
    play(run, page, watched, options).catch((e) => {
      run.early?.stop();
      run.loadFailed(errorText(e));
      return { error: `skirmish: ${errorText(e)}` };
    }),
    cannotDraw.then((why) => ({ error: `skirmish: ${why}`, cannotDraw: why })),
    stopped,
    gpuLost,
    deadline(options.deadlineSeconds, run),
    ...(run.net ? [connectionLost(run)] : []),
    ...(run.friendRoom ? [hostEnded(run.friendRoom).then(() => hostGone(run))] : []),
  ]);
  run.early?.stop();
  if (end.error) {
    worker.terminate(); // an engine that lacks a file would play on behind the card
    run.record?.end(end.error === CONNECTION_LOST ? "disconnected" : "crash");
  }
  clearInterval(loading);
  clearInterval(run.catchUp);
  stopSamples();
  run.stopFirsts?.();
  stopBegun();
  stopGuard();
  stopPing();
  run.memoryWatch?.stop();
  return resultOf(run, end);
}
