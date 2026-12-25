// Which LuaUI a run has: "stub" (replay logger alone), "whitelist" (luaui-whitelist.mjs),
// "barui" (whitelist plus BAR's admitted 2D panels, player/barui/) or "full". Any mode but
// "full" replaces the game's luaui.lua by an entry file including a write-directory handler.

import { barUiFiles, barUiHandler } from "../barui/luaui-barui.mjs";
import { RANGE_WIDGETS, rangeWidgetFile } from "../barui/option-settings.mjs";
import { OVERLAY_WIDGET_FILE } from "../barui/overlay-setting.mjs";
import { RESET_WIDGET_FILE } from "../barui/reset-settings.mjs";
import {
  AUTO_READY_FILE,
  AUTO_READY_PATH,
  AUTO_READY_URL,
} from "../skirmish/widgets/luaui-auto-ready.mjs";
import {
  DATA_SOURCE_FILE,
  DATA_SOURCE_PATH,
  DATA_SOURCE_WIDGET,
} from "../skirmish/widgets/luaui-data-source.mjs";
import { PAUSE_FILE, PAUSE_PATH, PAUSE_URL } from "../skirmish/widgets/luaui-pause.mjs";
import {
  NET_PLAYER_FILE,
  NET_PLAYER_PATH,
  netPlayerWidget,
} from "../spectate/worker/luaui-net-player.mjs";
import { ENTRY_STUB, HANDLER, HANDLER_PATH, luaUIIsOff } from "./luaui-stub.mjs";
import {
  WHITELIST_ENTRY,
  HANDLER_PATH as WHITELIST_PATH,
  WIDGET_FILES,
  whitelistHandler,
} from "./luaui-whitelist.mjs";

const LUAUI_MODES = ["stub", "whitelist", "barui", "full"];

export const luaUIMode = (name, fallback) => (LUAUI_MODES.includes(name) ? name : fallback);

const DATA_SOURCE = { path: DATA_SOURCE_PATH, text: DATA_SOURCE_WIDGET };
const AUTO_READY = { path: AUTO_READY_PATH, url: AUTO_READY_URL };
const PAUSE = { path: PAUSE_PATH, url: PAUSE_URL };

const WHITELISTED = [
  ...WIDGET_FILES,
  DATA_SOURCE_FILE,
  AUTO_READY_FILE,
  NET_PLAYER_FILE,
  PAUSE_FILE,
];

// The replay logger (engine/widgets/sync_logger.lua, written by engine-fs.mjs): ends a net
// player's run at frames= and logs checksums.
const LOGGER_FILE = "sync_logger.lua";

function readyWidgets({ autoReady, netPlayer, probes }) {
  if (netPlayer)
    return [
      {
        path: NET_PLAYER_PATH,
        text: netPlayerWidget({ autoReady: autoReady !== false, probes: probes !== false }),
      },
    ];
  return autoReady === false ? [] : [AUTO_READY];
}

function whitelist(own, extra = []) {
  return {
    entry: WHITELIST_ENTRY,
    handler: { path: WHITELIST_PATH, text: whitelistHandler([...WHITELISTED, ...extra]) },
    files: own,
  };
}

// The page's own files for BAR's settings window (barui/bar-config.mjs `files`).
function barUi(own, uiOptions) {
  const logger = uiOptions.logger ? [LOGGER_FILE] : [];
  const standIns = uiOptions.settingFiles
    ? [...RANGE_WIDGETS.map(rangeWidgetFile), OVERLAY_WIDGET_FILE, RESET_WIDGET_FILE]
    : [];
  return {
    entry: WHITELIST_ENTRY,
    handler: {
      path: WHITELIST_PATH,
      text: barUiHandler([...WHITELISTED, ...logger, ...standIns], uiOptions.panels),
    },
    files: [...own, ...barUiFiles(uiOptions), ...(uiOptions.settingFiles ?? [])],
  };
}

// {entry, handler: {path, text}, files: [{path, text} or {path, url}]}, or null for BAR's own
// LuaUI. Files are ours, in the write directory; one with a url is fetched by the worker.
// Settings that turn LuaUI off after the load always mean the stub.
// `uiOptions`: the UI bridge's options in barui mode (luaui-barui.mjs, optionsLua).
// `autoReady` (default true): starts a game whose players place their own start
// (startpostype 2) at once; the skirmish, where the player places it, leaves it out.
// `netPlayer`: a net game's player (luaui-net-player.mjs), readied as `autoReady` says,
// measuring the orders' round trip unless `probes` is false.
// `logger`: the replay logger runs beside BAR's panels.
export function luaUIReplacement(mode, settings, uiOptions = {}) {
  if (luaUIIsOff(settings) || mode === "stub" || !LUAUI_MODES.includes(mode))
    return { entry: ENTRY_STUB, handler: { path: HANDLER_PATH, text: HANDLER }, files: [] };
  const own = [DATA_SOURCE, PAUSE, ...readyWidgets(uiOptions)];
  if (mode === "whitelist") return whitelist(own, uiOptions.netPlayer ? [LOGGER_FILE] : []);
  if (mode === "barui") return barUi(own, uiOptions);
  return null;
}
