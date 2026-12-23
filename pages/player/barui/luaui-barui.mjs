// LuaUI setup for BAR's 2D panels: the admitted panels, their support widgets and the UI bridge files.
// Only admitted panels draw at all. Budgets are measured costs with headroom: mean DrawScreen ms and bytes per list.

import { HANDLER_PATH, whitelistHandler } from "../replay/luaui-whitelist.mjs";
import { hiddenOptions } from "./hidden-options.mjs";

export const ADMITTED_PANELS = [
  {
    file: "gui_gridmenu.lua",
    why: "BAR's grid build menu",
    // Measured on Mac: 0.17 ms mean, up to 7 ms rebuilding lists, 97 KB. The channel holds 512 KB.
    budget: { ms: 3, bytes: 200_000 },
  },
  {
    file: "gui_ordermenu.lua",
    why: "BAR's order menu: the selection's commands and states",
    // Measured: 0.09 to 0.12 ms mean, up to 7.5 ms rebuilding, 91 KB.
    budget: { ms: 3, bytes: 200_000 },
  },
  {
    file: "gui_top_bar.lua",
    why: "BAR's top bar: metal and energy, wind and tide, the commander count",
    // Measured: 0.17 ms mean, up to 3.3 ms, 68 KB.
    budget: { ms: 3, bytes: 150_000 },
  },
  {
    file: "gui_info.lua",
    why: "BAR's unit info panel: the selection, the hovered unit or building, the build menu's choice",
    // Measured: 0.07 ms mean, 15 KB with one unit. Large selections are unmeasured, hence the room.
    budget: { ms: 3, bytes: 100_000 },
  },
  {
    file: "gui_tooltip.lua",
    why: "BAR's tooltips: the text the other panels show for what the pointer is over",
    // Measured: 0.01 ms mean, up to 0.8 ms, 17 KB with a tooltip shown.
    budget: { ms: 3, bytes: 40_000 },
  },
  {
    file: "gui_top_bar_buttons.lua",
    why: "BAR's menu buttons at the top right: Settings and Mission open their windows, Quit its dialog",
    budget: { ms: 3, bytes: 30_000 },
  },
  {
    file: "gui_keybind_info.lua",
    why: "BAR's key help: the keybind list and keyboard (a page of the settings window)",
    budget: { ms: 5, bytes: 150_000 },
  },
  {
    file: "gui_idle_builders.lua",
    why: "BAR's idle builders bar",
    budget: { ms: 3, bytes: 30_000 },
  },
  {
    file: "gui_unitgroups.lua",
    why: "BAR's control groups bar",
    budget: { ms: 3, bytes: 30_000 },
  },
  {
    file: "gui_advplayerslist.lua",
    why: "BAR's players list: the players of the game, and the way to give units and resources to an ally",
    budget: { ms: 5, bytes: 150_000 },
  },
  {
    file: "gui_options.lua",
    why: "BAR's settings window (the Settings button)",
    budget: { ms: 5, bytes: 200_000 },
    // Its Initialize indexes these widgets of BAR's full LuaUI. They are reported on but never loaded.
    assumes: [
      "Pregame UI",
      "Pregame Queue",
      "Screen Mode/Resolution Switcher",
      "DrawUnitShape GL4",
      "HighlightUnit API GL4",
      "Defense Range GL4",
    ],
  },
  {
    file: "gui_chat.lua",
    why: "BAR's chat and console: the game's messages to all, allies and spectators, and its input (Enter)",
    budget: { ms: 3, bytes: 60_000 },
  },
  {
    file: "gui_advplayerslist_music_new.lua",
    why: "BAR's music player: it picks the tracks by the state of the game and shows its controls under the players list; its stream calls are the page's music (music.lua)",
    budget: { ms: 3, bytes: 60_000 },
  },
  {
    file: "gui_mission_info.lua",
    why: "BAR's mission briefing in a scenario (open at the start, and by the Mission button)",
    budget: { ms: 3, bytes: 100_000 },
  },
];

// Loaded, never drawn: [file, why, capability it may load without].
// The unit tracker needs GL4 only for debug drawing, which this headless engine lacks.
export const PANEL_SUPPORT = [
  ["gui_flowui.lua", "BAR's UI library the panels draw with (WG.FlowUI)"],
  ["gui_fonthandler.lua", "the panels' fonts (WG.fonts)"],
  [
    "gui_center_n_select.lua",
    "BAR selects the commander at the start of the game, so its build menu shows (it draws nothing)",
  ],
  [
    "api_unit_tracker_gl4.lua",
    "the visible units the idle builders bar counts (VisibleUnitAdded)",
    "gl4",
  ],
];

export const supportPasses = () =>
  Object.fromEntries(PANEL_SUPPORT.filter(([, , c]) => c).map(([file, , c]) => [file, c]));

// Their mouse call-ins leave BAR's handler, or they would take presses meant for the world.
export const PAGE_MOUSE = [
  [
    "cmd_customformations2.lua",
    "a right drag is the page's formation line (formation.mjs), handed to the widget's API",
  ],
];

export const BRIDGE_DIR = "LuaUI/barweb/";
// Literal URLs so the site build copies the files (pages/site/site-bundle.ts).
const BRIDGE_URLS = {
  "bridge.lua": new URL("./lua/bridge.lua", import.meta.url),
  "record.lua": new URL("./lua/record.lua", import.meta.url),
  "fonts.lua": new URL("./lua/fonts.lua", import.meta.url),
  "input.lua": new URL("./lua/input.lua", import.meta.url),
  "panels.lua": new URL("./lua/panels.lua", import.meta.url),
  "switches.lua": new URL("./lua/switches.lua", import.meta.url),
  "budget.lua": new URL("./lua/budget.lua", import.meta.url),
  "profile.lua": new URL("./lua/profile.lua", import.meta.url),
  "rows.lua": new URL("./lua/rows.lua", import.meta.url),
  "music.lua": new URL("./lua/music.lua", import.meta.url),
  "standins.lua": new URL("./lua/standins.lua", import.meta.url),
  "rest.lua": new URL("./lua/rest.lua", import.meta.url),
  "commands.lua": new URL("./lua/commands.lua", import.meta.url),
  "fixes.lua": new URL("./lua/fixes.lua", import.meta.url),
};
export const BRIDGE_FILES = Object.keys(BRIDGE_URLS);
export const ADMITTED_FILE = "admitted.lua";
export const OPTIONS_FILE = "options.lua";

const bridgeUrl = (file) => BRIDGE_URLS[file].href;

// Lua table: file name -> budget and assumed widgets.
export function admittedLua(panels = ADMITTED_PANELS) {
  const assumes = (names = []) =>
    names.length ? `, assumes = { ${names.map((n) => JSON.stringify(n)).join(", ")} }` : "";
  const entries = panels.map(
    ({ file, budget, assumes: names }) =>
      `  [${JSON.stringify(file)}] = { ms = ${budget.ms}, bytes = ${budget.bytes}${assumes(names)} },`,
  );
  return `return {\n${entries.join("\n")}\n}\n`;
}

// `files` narrows the panels for measurements. An empty list measures the bridge alone.
export const panelsOf = (files) =>
  files ? ADMITTED_PANELS.filter((p) => files.includes(p.file)) : ADMITTED_PANELS;

// Read by profile.lua, panels.lua and rows.lua.
export function optionsLua({ profile = false, passes = {}, pageMouse = [], hidden = [] } = {}) {
  const entries = Object.entries(passes).map(([file, c]) => `[${JSON.stringify(file)}] = "${c}"`);
  const mouse = pageMouse.map((file) => JSON.stringify(file)).join(", ");
  const rows = hidden.map((id) => JSON.stringify(id)).join(", ");
  return `return { profile = ${profile ? "true" : "false"}, passes = { ${entries.join(", ")} }, pageMouse = { ${mouse} }, hidden = { ${rows} } }\n`;
}

const passesOf = (files) => (panelsOf(files).length > 0 ? supportPasses() : {});

// Entries are {path, url} or {path, text}.
export function barUiFiles(options = {}) {
  return [
    ...BRIDGE_FILES.map((file) => ({ path: `${BRIDGE_DIR}${file}`, url: bridgeUrl(file) })),
    { path: `${BRIDGE_DIR}${ADMITTED_FILE}`, text: admittedLua(panelsOf(options.panels)) },
    {
      path: `${BRIDGE_DIR}${OPTIONS_FILE}`,
      text: optionsLua({
        ...options,
        passes: passesOf(options.panels),
        pageMouse: PAGE_MOUSE.map(([file]) => file),
        hidden: hiddenOptions(),
      }),
    },
  ];
}

const AROUND = {
  before: `local barWebUI = VFS.Include("${BRIDGE_DIR}bridge.lua", nil, VFS.RAW)\nbarWebUI.Install()`,
  after: "barWebUI.Attach()",
};

export function barUiHandler(whitelisted, files) {
  const admitted = panelsOf(files).map((p) => p.file);
  const support = admitted.length > 0 ? PANEL_SUPPORT.map(([file]) => file) : [];
  return whitelistHandler([...whitelisted, ...admitted, ...support], AROUND);
}

export { HANDLER_PATH };
