import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PHONE_LUA } from "./luaui-phone.mjs";

// The phone chunk runs under Lua 5.1 against a stand-in engine; `calls` records what it was told.
const PRELUDE = `
Json = { encode = function(v) return v end }
Game = { windMin = 0, windMax = 20, tidal = 15 }
CMD = { LOAD_ONTO = 76, SELFD = 65, GATHERWAIT = 14, SQUADWAIT = 15, DEATHWAIT = 16, TIMEWAIT = 17, AUTOREPAIRLEVEL = 135 }
calls = {}
local function record(name) return function(...)
  local args = { name }
  for _, v in ipairs({ ... }) do args[#args + 1] = tostring(v) end
  calls[#calls + 1] = table.concat(args, " ")
end end
function titleOf(desc) return desc.name:upper() end
-- 11 and 13 are idle mobile builders, 12 a factory, 14 a builder with orders
UnitDefs = {
  [11] = { isBuilder = true, canMove = true }, [12] = { isBuilder = true, isFactory = true },
  [13] = { isBuilder = true, canMove = true }, [14] = { isBuilder = true, canMove = true },
}
Spring = {
  GetMyTeamID = function() return 1 end,
  GetGaiaTeamID = function() return 9 end,
  GetTeamList = function() return { 0, 1, 9 } end,
  AreTeamsAllied = function(a, b) return a == b end,
  GetTeamColor = function() return 0.5, 0.25, 1 end,
  GetTeamInfo = function(team) return team, team, false, team == 0, "arm", team end,
  GetAIInfo = function() return 1, "Barb" end,
  GetPlayerInfo = function() return "Alice" end,
  GetTeamResources = function() return 100, 1000, 0, 5, 3, 0.8 end,
  GetTeamRulesParam = function() return 0.75 end,
  GetWind = function() return 0.6, 0, 0.8, 7.25 end,
  GetSelectedUnits = function() return { 11, 12 } end,
  GetTeamUnits = function() return { 14, 11, 13, 12 } end,
  GetUnitDefID = function(unit) return unit end,
  GetUnitCommandCount = function(unit) return unit == 14 and 2 or 0 end,
  GetUnitPosition = function(unit) return unit * 10, 0, unit * 100 end,
  GetGroupUnits = function() return { 21 } end,
  GetGroupUnitsCount = function(n) return n == 3 and 4 or 0 end,
  SetShareLevel = record("share"), SendLuaRulesMsg = record("rules"), SendCommands = record("send"),
  ShareResources = record("shareres"), SetUnitGroup = record("group"), SelectUnitArray = record("select"),
  GetActiveCmdDescs = function() return {
    { id = 0, type = 0, name = "stop", action = "stop", hidden = true },
    { id = 10, type = 10, name = "move", action = "move", disabled = true },
    { id = -5, type = 20, name = "build", action = "buildunit_x" },
    { id = 65, type = 0, name = "selfd", action = "selfd" },
    { id = 50, type = 5, name = "firestate", action = "firestate", params = { "1", "hold", "return", "fire" } },
    { id = 90, type = 11, name = "reclaim", action = "reclaim", params = { "200" } },
    { id = 7, type = 23, name = "number", action = "number" },
  } end,
}
`;

// Runs the requests (name and argument strings); returns each answer's fields as text and the calls.
function run(...requests) {
  const driver = `${PRELUDE}
local REQUESTS = assert(loadfile(arg[1]))()
local function show(v)
  if type(v) ~= "table" then return tostring(v) end
  local parts = {}
  for k, x in pairs(v) do parts[#parts + 1] = k .. "=" .. show(x) end
  table.sort(parts)
  return "{" .. table.concat(parts, " ") .. "}"
end
for i = 2, #arg do
  local name, argument = arg[i]:match("^(%S+)%s*(.*)$")
  local answer, why = REQUESTS[name](argument)
  print(answer and show(answer) or ("failed: " .. why))
end
for _, line in ipairs(calls) do print("call " .. line) end`;
  const dir = mkdtempSync(join(tmpdir(), "phone-"));
  writeFileSync(join(dir, "phone.lua"), `${PHONE_LUA}\nreturn PHONE_REQUESTS\n`);
  writeFileSync(join(dir, "driver.lua"), driver);
  const result = spawnSync(
    "lua5.1",
    [join(dir, "driver.lua"), join(dir, "phone.lua"), ...requests],
    {
      encoding: "latin1",
    },
  );
  assert.equal(result.stderr, "");
  return result.stdout.trim().split("\n");
}

test("the command list leaves out what BAR's order menu does: buildings, disabled, self-destruct, typed input; the engine's hidden flag does not count and names the modes' states", () => {
  const [answer] = run("commands");
  assert.ok(answer.includes("title=STOP"));
  assert.ok(answer.includes("state=1 states={1=hold 2=return 3=fire}"));
  assert.ok(answer.includes("radius=200"));
  assert.ok(["MOVE", "BUILD", "NUMBER", "SELFD"].every((t) => !answer.includes(t)));
});

test("share and converter levels are clamped and handed to the engine as BAR's top bar does", () => {
  const out = run("setshare metal 1.5", "setconv 5", "setshare gold 0.5");
  assert.equal(out[0], "{share=1}");
  assert.equal(out[1], "{conv=12}");
  assert.equal(out[2], "failed: setshare wants metal or energy and a level");
  assert.deepEqual(out.slice(3), ["call share metal 1", "call rules \u0089" + "12"]);
});

test("the players list names the AI, the player and an ally's stock, and leaves out Gaia", () => {
  const [answer] = run("players");
  assert.ok(answer.includes("name=Barb") && answer.includes("name=Alice"));
  assert.ok(!answer.includes("team=9"));
  assert.equal(answer.split("cur=").length - 1, 2); // metal and energy of the one allied team (mine)
});

test("the resources name the wind's strength and range and the tides", () => {
  const [answer] = run("resources");
  assert.ok(answer.includes("wind={max=20 min=0 now=7.25}"), answer);
  assert.ok(answer.includes("tidal=15"), answer);
});

test("resources are given only to an ally", () => {
  assert.deepEqual(run("shareto 0 metal 50", "shareto 1 energy 20").slice(0, 2), [
    "failed: not an ally",
    "{shared=20}",
  ]);
});

test("a group takes the selection; selecting it reads the group", () => {
  const out = run("addgroup 3", "selgroup 3", "addgroup 12");
  assert.deepEqual(out.slice(0, 3), ["{added=2}", "{selected=1}", "failed: addgroup wants 1 to 9"]);
  assert.ok(out.includes("call group 11 3") && out.includes("call group 12 3"));
});

test("only BAR's own selection actions run, and none lets the selection go", () => {
  const out = run("select idle", "select quit", "select none");
  assert.equal(out[1], "failed: select wants idlebuilder, idle, all or none");
  assert.equal(out[2], "{ok=true}");
  assert.ok(out.some((line) => line.startsWith("call select ")));
  assert.ok(out.includes("call send select AllMap+_Not_Builder_Idle+_ClearSelection_SelectAll+"));
});

test("group sizes are listed 1 to 9", () => {
  assert.equal(run("groups")[0], "{1=0 2=0 3=4 4=0 5=0 6=0 7=0 8=0 9=0}");
});

test("the idle builder after the one selected is selected, with its place", () => {
  // selected now: 11, so the next idle mobile builder is 13 (12 is a factory, 14 has orders)
  const out = run("select idlebuilder");
  assert.equal(out[0], "{at={1=130 2=1300} selected=1}");
  assert.ok(out.some((line) => line.startsWith("call select table")));
});
