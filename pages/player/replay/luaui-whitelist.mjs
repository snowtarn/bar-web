// The LuaUI of a skirmish: BAR's widget handler and only the widgets of its logic that draw
// nothing and need no mouse or keys. A replay keeps the stub (luaui-stub.mjs); the full LuaUI
// costs about 3 s of load and 28 % of simulation time (measured against SimpleAI).
// The stub's entry includes the handler below, which runs BAR's LuaUI/main.lua unchanged but
// cuts the widget folder listings to the files named here (BAR's LuaUI/Config is the player's).
// Chosen from test-32071-e1cbffe: widgets on by default with no draw call-in or gl function
// (parser-based classifier) that act on orders, unit states or builder queues, and the hotkeys
// widget, whose key bindings the engine resolves the page's keys with.

import { entryStub } from "./luaui-stub.mjs";

export const HANDLER_PATH = "LuaUI/skirmish_main.lua";

export const WIDGETS = [
  ["api_build_orders.lua", "spreads the orders of a set of buildings over the builders"],
  ["api_builder_queue.lua", "tracks each builder's queue for the widgets that read it"],
  [
    "api_resource_spot_builder.lua",
    "builds extractors and geothermal plants on spots for other widgets",
  ],
  ["api_resource_spot_finder.lua", "finds metal and geothermal spots (WG.resource_spot_finder)"],
  ["api_shared_state.lua", "common game state for the others (WG.sharedstate)"],
  [
    "cmd_area_commands_filter.lua",
    "Alt or Ctrl area commands on a unit take only that kind of target",
  ],
  ["cmd_area_mex.lua", "adds the order to cap every extractor spot in an area"],
  ["cmd_area_unload.lua", "unloads an area with equal spacing"],
  ["cmd_attack_no_ally.lua", "an attack on an ally becomes an attack on the ground"],
  ["cmd_bomber_attack_building_ground.lua", "bombers attack the ground under buildings"],
  ["cmd_buildsplit.lua", "splits a build over builders, and builders over a build"],
  [
    "cmd_bar_hotkeys.lua",
    "loads BAR's key bindings (the player's profile, Grid by default) into the engine, which resolves the page's keys",
  ],
  ["cmd_chainactions.lua", "chains Lua actions (a keymap file's chain)"],
  ["cmd_commandinsert.lua", "inserts commands into the queue (Shift and Space)"],
  ["cmd_commandq_manager.lua", "skips the current command or cancels the last"],
  [
    "cmd_customformations2.lua",
    "formation lines: the page draws the line and hands its points to the widget's own API " +
      "(WG.customformations), which assigns the units and gives the orders; its drawing never runs",
  ],
  ["cmd_comselect.lua", "selects any flavour of commander by one key's action"],
  ["cmd_dgun_no_ally.lua", "the commander's D-gun does not aim at an ally"],
  ["cmd_exclude_walls_area_attacks.lua", "walls are left out of area attacks when units are there"],
  ["cmd_fac_holdposition.lua", "new factories and their units get hold position"],
  ["cmd_factory_guard_pref.lua", "factories guard by default"],
  ["cmd_guard_damaged_constructors.lua", "a right click on a damaged constructor guards it"],
  ["cmd_guard_remove.lua", "new orders replace a builder's guard or patrol"],
  [
    "cmd_guard_transport_factory.lua",
    "a transport guarding a factory carries its units to the rally point",
  ],
  ["cmd_holdfire_fix.lua", "hold fire holds fire at once"],
  ["cmd_limit_build_spacing.lua", "limits the build spacing"],
  ["cmd_nanoturrets_assist_priority.lua", "patrolling nano turrets help a new turret first"],
  ["cmd_nanoturrets_assist_range.lua", "orders to nano turrets out of range are not given to them"],
  ["cmd_no_duplicate_orders.lua", "blocks duplicate attack, repair and build orders"],
  ["cmd_onoff.lua", "the on/off action works for units with their own switch"],
  ["cmd_persistent_build_spacing.lua", "remembers the build spacing of each building"],
  ["cmd_skip_allied_upgrade.lua", "toggle: upgrades of extractors leave allied ones alone"],
  ["cmd_state_reverse_toggle.lua", "state buttons with three states toggle in reverse too"],
  ["cmd_stop_selfd.lua", "stop cancels self-destruct"],
  ["cmd_toggle_key.lua", "a toggle that is on while its key is held"],
  ["cmd_transport_preserve_commands.lua", "a transport keeps its orders after a drop"],
  ["cmd_unitgroup_clear_selection_on_empty.lua", "an empty control group clears the selection"],
  ["unit_area_reclaim_enemy.lua", "area reclaim on the ground or an enemy takes enemies only"],
  ["unit_auto_cloak.lua", "cloakable units cloak by themselves"],
  ["unit_auto_group.lua", "puts new units into the control group of their type"],
  ["unit_auto_repair_idle_builders.lua", "idle builders repair damaged allies nearby"],
  ["unit_autofirstbuildfacing.lua", "the first building faces the map's centre"],
  ["unit_bombers_default_hold_fire.lua", "new bombers hold fire"],
  ["unit_builder_priority.lua", "low or high priority for builders, labs and nano turrets"],
  ["unit_clean_builder_queue.lua", "removes finished buildings from builders' queues"],
  ["unit_cloak_firestate.lua", "cloaked units hold fire; the state returns when they decloak"],
  ["unit_default_spy_move_cloaked.lua", "cloaked builders default to move, not reclaim or attack"],
  ["unit_dgun_stall_assist.lua", "builders and factories wait while the D-gun stalls"],
  ["unit_factory_assist_fix.lua", "builders do not pull units out of a factory they assist"],
  ["unit_factory_quota.lua", "keeps a quota of units per factory"],
  ["unit_idle_guard.lua", "constructors guard a factory when they are idle after building"],
  ["unit_immobile_builder.lua", "immobile builders on maneuver with a fight order"],
  ["unit_load_own_moving.lua", "own moving units can be loaded"],
  ["unit_set_fighters_fly.lua", "new fighters fly (not manoeuvre)"],
  ["unit_smart_area_reclaim.lua", "area reclaim takes metal or energy by the centre feature"],
  ["unit_stateprefs.lua", "sets units' states to the player's preference"],
];

export const WIDGET_FILES = WIDGETS.map(([file]) => file);

// The Lua handler. BAR's widget handler lists its widget folders with VFS.DirList while
// main.lua loads: the list is cut to the whitelist, Rml widget folders (all drawn) to nothing,
// and VFS.DirList is restored after. `around` adds Lua just before (`before`) and after (`after`).
export function whitelistHandler(files = WIDGET_FILES, around = { before: "", after: "" }) {
  const set = files.map((file) => `  [${JSON.stringify(file)}] = true,`).join("\n");
  return `local WHITELIST = {\n${set}\n}
local WIDGET_FOLDERS = { "^LuaUI/Widgets", "^modules/[^/]+/widgets" }
local RML_FOLDERS = { "^LuaUI/RmlWidgets", "^modules/[^/]+/rml_widgets" }
local STARTUP = "LuaUI/main.lua"

LUAUI_VERSION = "LuaUI v0.3"
LUAUI_DIRNAME = "LuaUI/"
VFS.DEF_MODE = VFS.RAW_FIRST

local function isIn(folder, patterns)
  for _, pattern in ipairs(patterns) do
    if folder:find(pattern) then return true end
  end
  return false
end

local function whitelisted(files)
  local kept = {}
  for _, file in ipairs(files) do
    if WHITELIST[file:match("[^/]+$")] then kept[#kept + 1] = file end
  end
  return kept
end

local function filtered(dirList)
  return function(folder, ...)
    local files = dirList(folder, ...)
    if isIn(folder, RML_FOLDERS) then return {} end
    return isIn(folder, WIDGET_FOLDERS) and whitelisted(files) or files
  end
end

${around.before}
local dirList = VFS.DirList
VFS.DirList = filtered(dirList)
local text = VFS.LoadFile(STARTUP, VFS.ZIP)
local chunk, err = loadstring(text or "", STARTUP)
if not chunk then Script.Kill("Failed to load " .. STARTUP .. " (" .. tostring(err) .. ")") end
local ok, failure = pcall(chunk)
VFS.DirList = dirList
if not ok then error(failure, 0) end
${around.after}
`;
}

// The entry file that replaces BAR's luaui.lua.
export const WHITELIST_ENTRY = entryStub(
  HANDLER_PATH,
  "skirmish: BAR's LuaUI with the whitelisted widgets only.",
);
