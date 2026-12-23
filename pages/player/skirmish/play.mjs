// Playing a live game: the skirmish features on the page's canvas, BAR's camera keys and edge
// scrolling, and no browser menu on a right click. Also used by the engine viewer's skirmish=1.

import { CameraTouch, optionsOf, PLAY_CAMERA_KEYS } from "../../../renderer/ts/scene/dist/index.js";
import { browserStorage } from "../../shared/storage.mjs";
import { track } from "../../usage/track.mjs";
import { barui } from "../barui/barui.mjs";
import { areaOrders } from "../features/area-orders.mjs";
import { buildPreview } from "../features/build-preview.mjs";
import { commanderHurt } from "../features/commander-hurt.mjs";
import { blockContextMenu } from "../features/context-menu.mjs";
import { coverageView } from "../features/coverage-view.mjs";
import { createDataSource } from "../features/data-source.mjs";
import { engineKeys } from "../features/engine-keys.mjs";
import { formation } from "../features/formation.mjs";
import { createGameData } from "../features/game-data.mjs";
import { attachHost, createHost } from "../features/host.mjs";
import { createInputMode } from "../features/input-mode.mjs";
import { mapMarks } from "../features/map-marks.mjs";
import { metalSpots } from "../features/metal-spots.mjs";
import { minimapSize } from "../features/minimap-size.mjs";
import { AREA_TYPES, orders } from "../features/orders.mjs";
import { overlayContext } from "../features/overlays.mjs";
import { pickHintFeature } from "../features/pick-hint.mjs";
import { rangeRings } from "../features/range-rings.mjs";
import { sharedRangeSettings } from "../features/range-settings.mjs";
import { reclaimFields } from "../features/reclaim-fields.mjs";
import { selection } from "../features/selection.mjs";
import { sensorCoverage } from "../features/sensor-coverage.mjs";
import { shields } from "../features/shields.mjs";
import { startBoxes } from "../features/start-boxes.mjs";
import { startPlacing } from "../features/start-placing.mjs";
import { unitMarks } from "../features/unit-marks.mjs";
import { unitStates } from "../features/unit-states.mjs";
import { inWords, NOTICE_STRINGS } from "../ui/bar-notice.mjs";
import { chatLineOf } from "../ui/engine-chat.mjs";
import { iconSizeSlider } from "../ui/icon-size.mjs";
import {
  fullscreenSupported,
  installedApp,
  isFullscreen,
  offersFullscreen,
  onFullscreenChange,
  toggleFullscreen,
} from "../ui/screen.mjs";
import { mountShiftMenuHint } from "../ui/shift-menu-hint.mjs";
import { wireTouchCamera } from "../ui/touch-camera.mjs";
import { readGameJson } from "../viewer/game-json.mjs";
import { mountPhoneBar } from "./phone-bar.mjs";
import { mountPhoneChat } from "./phone-chat.mjs";
import { createMenuActions, menuRows, mountMenu, settingRows } from "./phone-menu.mjs";
import { createCommandPresses, mountPhoneOrders } from "./phone-orders.mjs";
import { mountPhonePaused } from "./phone-paused.mjs";
import { mountPlayers } from "./phone-players.mjs";
import { mountPhoneResources } from "./phone-resources.mjs";
import { PLAYER_TEAM } from "./setup.mjs";
import { createOrderPad } from "./touch-orders.mjs";
import { createPlaySink } from "./touch-play.mjs";

export const SKIRMISH_FEATURES = [
  barui,
  orders,
  areaOrders,
  buildPreview,
  formation,
  selection,
  pickHintFeature,
  engineKeys,
  rangeRings,
  metalSpots,
  sensorCoverage,
  coverageView,
  shields,
  unitStates,
  commanderHurt,
  unitMarks,
  reclaimFields,
  minimapSize,
  startBoxes,
  startPlacing,
  mapMarks,
];

const LIVE = { mode: "skirmish", device: "desktop", offers: ["orders", "selection", "luaData"] };
export const liveWith = (ui) => (ui ? { ...LIVE, offers: [...LIVE.offers, "uiPanels"] } : LIVE);

function areaChosen(orders) {
  const id = orders.chosenCommand();
  return id !== null && id > 0 && AREA_TYPES.has(orders.describe?.(id)?.type);
}

function mountTouch({
  canvas,
  viewer,
  host,
  mode,
  channel,
  root,
  minimap,
  frameInfo,
  onQuit,
  source,
  chat,
  read,
}) {
  const touch = new CameraTouch(viewer.camera);
  touch.bounds = viewer.mapSize();
  const pad = createOrderPad({ orders: host.part("orders"), channel, optionsOf });
  const coarse = globalThis.matchMedia?.("(pointer: coarse)").matches === true;
  const pictures = () => host.part("barui")?.pictures() ?? [];
  const phone = coarse
    ? mountPhoneUi({
        root,
        channel,
        minimap,
        frameInfo,
        onQuit,
        source,
        chat,
        read,
        viewer,
        pad,
        orders: host.part("orders"),
        pictures,
      })
    : { stop() {} }; // BAR's order menu serves a computer
  const sink = createPlaySink({
    host,
    canvas,
    keys: pad.keys,
    idle: () => mode.state.kind === "idle",
    selected: () => viewer.selection.length > 0,
    areaChosen: () => areaChosen(host.part("orders")),
    dragIsLeft: () => viewer.selection.length === 0 || areaChosen(host.part("orders")),
    overPanel: (at) => host.part("barui")?.covers(at) ?? false,
  });
  const wired = wireTouchCamera(canvas, { viewer, touch, play: sink });
  return () => {
    wired.stop();
    sink.stop();
    phone.stop();
  };
}

// BAR's notices are put in words once the game's texts are read, keeping their order.
function mountChatOf(root, chat, channel, bar, read) {
  const sheet = mountPhoneChat(root, {
    send: (line) => channel.action([line]),
    onUnread: (on) => bar().unread(on),
  });
  const strings = chat ? readGameJson(read, NOTICE_STRINGS) : null;
  const unlisten = chat?.listen((lines) => {
    for (const line of lines) {
      const message = chatLineOf(line, chat.spectators);
      if (message) strings.then((texts) => sheet.add(inWords(message, texts)));
    }
  });
  return {
    open: sheet.open,
    stop() {
      unlisten?.();
      sheet.stop();
    },
  };
}

// The menu's full screen, or null where the browser has none for a page (iPhone) or no bars to
// hide (an installed app, which full screen itself also looks like).
function phoneFullscreen() {
  const installed = !isFullscreen() && installedApp();
  if (!offersFullscreen({ supported: fullscreenSupported(), installed })) return null;
  return {
    get on() {
      return isFullscreen();
    },
    toggle: async () => track("fullscreen", { on: await toggleFullscreen() }),
  };
}

function mountPhoneUi({
  root,
  channel,
  minimap,
  frameInfo,
  onQuit,
  source,
  viewer,
  pad,
  orders,
  chat,
  read,
  pictures,
}) {
  const ranges = sharedRangeSettings();
  const fullscreen = phoneFullscreen();
  const send = (line) => channel.uiInput([line]);
  const act = createMenuActions({
    send,
    act: (line) => channel.action([line]),
    minimap,
    frameInfo,
    ranges,
    fullscreen,
  });
  const menu = mountMenu(root, {
    settings: () => settingRows(ranges),
    sliders: () => iconSizeSlider(viewer, browserStorage()),
    rows: () =>
      menuRows({
        minimapOn: minimap?.visible ?? false,
        frameOn: frameInfo?.on ?? false,
        fullscreen,
      }),
    act,
    leave: onQuit,
  });
  const unwatch = onFullscreenChange(menu.refresh);
  const players = mountPlayers(root, { source });
  const talk = mountChatOf(root, chat, channel, () => bar, read);
  const bar = mountPhoneBar(root, {
    open: menu.open,
    players: players.open,
    chat: talk.open,
    pictures,
  });
  const content = mountPhoneOrders(bar.body, {
    root,
    source,
    pad,
    selected: () => viewer.selection.length > 0,
    chosen: () => orders.chosenCommand(),
    press: createCommandPresses({ pad, channel, optionsOf }),
    lookAt: (x, z) => viewer.camera.target.set([x, viewer.camera.target[1], z]),
  });
  const resources = mountPhoneResources(root, { source, minimap });
  const paused = mountPhonePaused(root, { viewer, resume: () => act("pause") });
  return {
    stop() {
      unwatch();
      paused.stop();
      resources.stop();
      content.stop();
      players.stop();
      talk.stop();
      bar.stop();
      menu.stop();
    },
  };
}

function startGameData(channel, answers, source = createDataSource({ channel, answers })) {
  return { data: createGameData(source), source };
}

// `skirmish` in the result is what scripts and the checks drive. `touch` is false for a page with
// its own touch camera, as the engine viewer's.
export function startPlay({
  viewer,
  channel,
  answers,
  canvas,
  root = document.body,
  read,
  mapMetal,
  ui = null,
  showUiStats = false,
  minimap = null,
  minimapSettings = undefined,
  onMusic = undefined,
  frameInfo = null,
  playerTeam = PLAYER_TEAM,
  source: madeSource = undefined,
  touch = true,
  onQuit = () => location.assign(location.pathname),
  startOutlines = null,
  chat = null,
}) {
  viewer.cameraKeys = PLAY_CAMERA_KEYS;
  viewer.edgeScroll = true;
  const unblockMenu = blockContextMenu(root.ownerDocument ?? document);
  const stopShiftHint = mountShiftMenuHint(root);
  const mode = createInputMode();
  const { data: gameData, source } = startGameData(channel, answers, madeSource);
  const context = {
    ...overlayContext({ viewer, canvas, root, read, mapMetal, gameData }),
    channel,
    dataSource: source,
    mode,
    playerTeam,
    ui,
    showStats: showUiStats,
    minimap,
    minimapSettings,
    onMusic,
    startOutlines,
  };
  const host = createHost(SKIRMISH_FEATURES, liveWith(ui), context);
  viewer.edgePanels = (at) => host.part("barui")?.covers(at) ?? false;
  const detach = attachHost(host, canvas);
  const stopTouch = touch
    ? mountTouch({
        canvas,
        viewer,
        host,
        mode,
        channel,
        root,
        minimap,
        frameInfo,
        onQuit,
        source,
        chat,
        read,
      })
    : () => {};
  const given = host.part("orders");
  const skirmish = {
    status: () => channel.status(),
    sent: given.sent,
    rightClickAt: given.rightClickAt,
    ask: (text) => source.request(text),
    channel,
    mode,
    chosenCommand: () => given.chosenCommand(),
    gameData, // promises
    ui: host.part("barui"),
    preview: () => host.part("build-preview")?.report() ?? null,
    report: () => host.report(),
  };
  return {
    host,
    skirmish,
    stop() {
      detach();
      stopTouch();
      host.stop();
      source.stop();
      unblockMenu();
      stopShiftHint();
      viewer.edgeScroll = false;
    },
  };
}
