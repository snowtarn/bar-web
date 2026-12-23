import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { UNIT_MARKS_LUA } from "./luaui-unit-marks.mjs";

// A stand-in for the engine: units 1 (a builder), 2 (a factory) and 3 (a tank) of the player's
// team 0, 4 (a tank) of its ally's team 1. Every table below may be changed by a test's steps.
const PRELUDE = `
UnitDefs = {
  [1] = { name = "armck", buildSpeed = 90, canAssist = true, canMove = true, weapons = {} },
  [2] = { name = "armlab", buildSpeed = 100, buildOptions = { 1 }, isFactory = true, weapons = {} },
  [3] = { name = "armbull", canMove = true, weapons = { { weaponDef = 1 } } },
}
WeaponDefs = { {} }
CMD = { WAIT = 5, SELFD = 65, FIRE_STATE = 45 }
GameCMD = { USER_FIRESTATE = 99 }
WG = {}
teams, defs = { 0, 0, 0, 1 }, { 1, 2, 3, 3 }
frame, spectating = 0, false
repeats, selfD, fire, experience, ais = {}, {}, {}, {}, {}
queues = { { 10 }, { 10 }, { 10 }, { 10 } }
looks = 0

local function commandsOf(id)
  local commands = {}
  for i, command in ipairs(queues[id]) do commands[i] = { id = command } end
  return commands
end
Spring = {
  GetSpectatingState = function() return spectating, spectating end,
  GetMyTeamID = function() return 0 end,
  GetMyAllyTeamID = function() return 0 end,
  GetTeamList = function() return { 0, 1 } end,
  GetTeamUnits = function(team) return team == 0 and { 1, 2, 3 } or { 4 } end,
  GetAllUnits = function() return { 1, 2, 3, 4 } end,
  GetUnitDefID = function(id) looks = looks + 1 return defs[id] end,
  GetUnitTeam = function(id) return teams[id] end,
  GetGameFrame = function() return frame end,
  GetUnitIsBeingBuilt = function() return false end,
  GetUnitTransporter = function() end,
  GetTeamLuaAI = function(team) return ais[team] end,
  GetUnitExperience = function(id) return experience[id] end,
  GetUnitSelfDTime = function(id) return selfD[id] or 0 end,
  GetUnitStates = function(id) return fire[id] or 2, 1, 0, repeats[id] or false end,
  GetUnitCurrentCommand = function(id) return queues[id][1] end,
  GetUnitCommandCount = function(id) return #queues[id] end,
  GetUnitCommands = commandsOf,
  GetFactoryCommands = commandsOf,
  GetFactoryCommandCount = function(id) return #queues[id] end,
}
-- BAR's two files: an order is the player's own if its second parameter says so.
VFS = { Include = function(file)
  if file:find("commands") then
    return { decodeFirestateUnitCommand = function(_, params) return params[1], params[2] == 1 end }
  end
  return { getUnitUserFirestate = function(id) return fire[id] end }
end }
widget = {}
`;

// Runs the steps (Lua) in turn and returns the marks LuaUI then answers with, by unit.
function marksAfter(...steps) {
  const program = [PRELUDE, UNIT_MARKS_LUA, ...steps, "print(unitMarks().marks)"].join("\n");
  const run = spawnSync("lua5.1", ["-"], { input: program, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const words = run.stdout.trim().split("\n").at(-1)?.split(" ") ?? [];
  const pairs = words.flatMap((word, i) => (i % 2 === 1 ? [[words[i - 1], word]] : []));
  return Object.fromEntries(pairs);
}

const SPECTATOR = "spectating = true";
const LATER = "unitMarks() frame = frame + 240";

test("a builder or factory with no orders is idle after eight seconds, a tank never", () => {
  const idle = "queues = { {}, {}, {}, {} }";
  assert.deepEqual(marksAfter(idle), {});
  assert.deepEqual(marksAfter(idle, LATER), { 1: "z", 2: "z" });
});

test("the eight seconds start again after an order", () => {
  const busy = "queues[1] = { 10 }";
  const idle = "queues[1] = {}";
  assert.deepEqual(marksAfter(idle, LATER, busy, "unitMarks()", idle), {});
});

test("a unit waits while the wait is its first order; only this player's own are told", () => {
  assert.deepEqual(marksAfter("queues = { { 10, 5 }, { 5 }, { 5, 10 }, { 5 } }"), {
    2: "w",
    3: "w",
  });
});

test("allies' units show that they repeat and destroy themselves", () => {
  assert.deepEqual(marksAfter("repeats[4], selfD[4] = true, 7"), { 4: "s4r" });
});

test("a spectator is told of no one's idle or waiting units", () => {
  const steps = [SPECTATOR, "queues = { {}, {}, { 5 }, {} } repeats[2] = true", LATER];
  assert.deepEqual(marksAfter(...steps), { 2: "r" });
});

const order = (unit, command, params = "{}", options = "{}") =>
  `widget:UnitCommand(${unit}, 0, 0, ${command}, ${params}, ${options})`;

test("a self-destruct after the other orders shows without seconds, until it is taken back", () => {
  const queued = ["queues[3] = { 10, 65 }", order(3, 65, "{}", "{ shift = true }")];
  assert.deepEqual(marksAfter(...queued), { 3: "s" });
  assert.deepEqual(marksAfter(...queued, "unitMarks() queues[3] = { 10 }"), {});
});

test("hold fire shows when the player chose it, not when a widget did, and while it lasts", () => {
  const hold = "fire[3] = 0";
  assert.deepEqual(marksAfter(hold, order(3, 45, "{ 0, 1 }")), { 3: "h" });
  assert.deepEqual(marksAfter(hold, order(3, 45, "{ 0, 0 }")), {});
  assert.deepEqual(marksAfter(hold, order(3, 45, "{ 0, 1 }"), "unitMarks() fire[3] = 3"), {});
});

test("experience above the first of the sixteen ranks shows as the rank", () => {
  assert.deepEqual(marksAfter("experience = { 0.05, 0.06, 0.4, 5 }"), {
    2: "x2",
    3: "x8",
    4: "x16",
  });
});

test("Raptors and Scavengers have no ranks", () => {
  assert.deepEqual(marksAfter("experience[4], ais[1] = 5, 'RaptorsAI'"), {});
});

test("a unit that is gone is forgotten", () => {
  const gone = "widget:UnitDestroyed(4) teams, defs = { 0, 0, 0 }, { 1, 2, 3 }";
  assert.deepEqual(marksAfter("repeats[4] = true unitMarks()", gone), {});
});

const MANY = `
local all = {}
for id = 1, 2000 do all[id], defs[id], queues[id] = id, 3, { 10 } end
Spring.GetTeamUnits = function(team) return team == 0 and all or {} end`;

test("of thousands of units a request looks at a slice, and at those with new orders", () => {
  assert.deepEqual(
    marksAfter(MANY, "unitMarks() looks = 0 unitMarks() assert(looks == 250, looks)"),
    {},
  );
  const ordered = [MANY, "repeats[1900] = true", order(1900, 1)];
  assert.deepEqual(marksAfter(...ordered), { 1900: "r" });
});
