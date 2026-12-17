import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { netPlayerWidget } from "./luaui-net-player.mjs";

// Runs the widget under Lua 5.1 (LuaUI's Lua) in the pre-game, with the game's `draft` modoption
// (nil: none) and `spectating`, through `updates` Updates; prints each LuaRules message it sends.
function rulesMessages({ draft, spectating = false, updates = 3 }) {
  const driver = `
Game = { startPosType = 2 }
WG = {}
Spring = {
  Echo = function() end,
  GetTimer = function() return 0 end,
  DiffTimers = function() return 0 end,
  GetModOptions = function() return { draft_mode = ${draft ? `"${draft}"` : "nil"} } end,
  GetGameFrame = function() return 0 end,
  GetSpectatingState = function() return ${spectating} end,
  SendLuaRulesMsg = function(msg) print(msg) end,
}
widget = {}
local chunk = assert(loadfile(arg[1]))
setfenv(chunk, setmetatable({ widget = widget }, { __index = _G }))
chunk()
widget:Initialize()
for _ = 1, ${updates} do widget:Update() end`;
  const dir = mkdtempSync(join(tmpdir(), "net-player-"));
  writeFileSync(join(dir, "widget.lua"), netPlayerWidget({ autoReady: false, probes: false }));
  writeFileSync(join(dir, "driver.lua"), driver);
  const run = spawnSync("lua5.1", [join(dir, "driver.lua"), join(dir, "widget.lua")], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim().split("\n").filter(Boolean);
}

const WIDGET = netPlayerWidget();

test("GameSetup readies the player, as BAR's own auto-ready does", () => {
  assert.match(WIDGET, /function widget:GameSetup[\s\S]*return true, true/);
  assert.match(WIDGET, /local AUTO_READY = true/);
});

test("without GameSetup it asks for its box's centre with the ready flag", () => {
  assert.match(WIDGET, /Spring\.RequestStartPosition\(x, .*, z, true\)/);
});

test("it never uses forcestart, which only the game server's host may give", () => {
  assert.doesNotMatch(WIDGET, /SendCommands\("forcestart"\)/);
});

test("an order's round trip ends when the simulation executes it", () => {
  assert.match(WIDGET, /Spring\.GiveOrderToUnit\(unit, CMD\.MOVE/);
  assert.match(WIDGET, /function widget:UnitCommand/);
  assert.match(WIDGET, /local PROBES = 8/);
});

test("a page that places the start and plays itself turns the ready and the probes off", () => {
  const quiet = netPlayerWidget({ autoReady: false, probes: false });
  assert.match(quiet, /local AUTO_READY = false/);
  assert.match(quiet, /local PROBES = 0/);
  assert.match(quiet, /WG\.webNetPlayer = true/);
});

test("a player says once that it has joined, and joins the draft when the game has one", () => {
  assert.deepEqual(rulesMessages({ draft: "random" }), ["joined_game", "i_have_joined_fair"]);
  assert.deepEqual(rulesMessages({ draft: "disabled" }), ["joined_game"]);
  assert.deepEqual(rulesMessages({ draft: null }), ["joined_game"]);
});

test("a spectator says nothing", () => {
  assert.deepEqual(rulesMessages({ draft: "random", spectating: true }), []);
});
