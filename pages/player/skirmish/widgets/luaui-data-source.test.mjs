import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DATA_SOURCE_GLOBAL, DATA_SOURCE_PATH, DATA_SOURCE_WIDGET } from "./luaui-data-source.mjs";

// The widget runs under Lua 5.1 (LuaUI's Lua) against a small stand-in for the engine's tables:
// two units (one a building with a radar and two weapons), one weapon of each kind, a finder with
// one spot. The stand-in's JSON is a Lua table's keys in order, which is enough to read.
const PRELUDE = `
local function encode(v)
  if type(v) ~= "table" then return type(v) == "string" and '"' .. v .. '"' or tostring(v) end
  if next(v) == nil or #v > 0 then
    local parts = {}
    for _, item in ipairs(v) do parts[#parts + 1] = encode(item) end
    return "[" .. table.concat(parts, ",") .. "]"
  end
  local keys = {}
  for key in pairs(v) do keys[#keys + 1] = key end
  table.sort(keys)
  local parts = {}
  for _, key in ipairs(keys) do parts[#parts + 1] = '"' .. key .. '":' .. encode(v[key]) end
  return "{" .. table.concat(parts, ",") .. "}"
end

VFS = { Include = function(path)
  if path:find("json") then return { encode = encode } end
  return { ARMADA = "arm", CORTEX = "cor" }
end }

WeaponDefs = {
  [1] = { range = 300, type = "Cannon", canAttackGround = true, waterWeapon = false, manualFire = false },
  [2] = { range = 900, type = "MissileLauncher", canAttackGround = false, waterWeapon = false, manualFire = false, reload = 8 },
  [3] = { range = 350, type = "Shield", isShield = true, shieldPower = 1000, shieldRadius = 350, interceptor = 0, coverageRange = 0 },
  [4] = { range = 72000, type = "StarburstLauncher", interceptor = 1, coverageRange = 2000 },
}
UnitDefs = {
  [1] = { name = "armmex", buildpicname = "ARMMEX.DDS", xsize = 6, zsize = 6, isBuilding = true,
    extractsMetal = 0.001, radarDistance = 0, weapons = {} },
  [2] = { name = "corlight", buildpicname = "CORLIGHT.DDS", xsize = 4, zsize = 4, canMove = true, hideDamage = true,
    radarDistance = 1200, sightDistance = 400, airLosRadius = 600,
    weapons = { [1] = { weaponDef = 1, onlyTargets = {} }, [2] = { weaponDef = 2, onlyTargets = { vtol = true } } } },
  [3] = { name = "armgate", customParams = { shield_radius = "550", shield_power = "1000", shield_emit_height = "40" }, shieldWeaponDef = 3, canStockpile = true, xsize = 6, zsize = 6, isBuilding = true, isBuilder = true, isFactory = true, buildDistance = 400,
    onOffable = true, sonarDistanceJam = 300, seismicDistance = 1500, kamikazeDistance = 80,
    weapons = { [1] = { weaponDef = 3, onlyTargets = {} }, [2] = { weaponDef = 4, onlyTargets = {} } } },
}
Game = { extractorRadius = 100, mapSizeX = 8192, mapSizeZ = 8192, startPosType = 2 }
CMD = { LOAD_ONTO = 76, SELFD = 65, GATHERWAIT = 14, SQUADWAIT = 15, DEATHWAIT = 16, TIMEWAIT = 17, AUTOREPAIRLEVEL = 135 }
WG = { resource_spot_finder = { isMetalMap = false,
  metalSpotsList = { { x = 10, z = 20, worth = 1500, minX = 0, maxX = 30, minZ = 5, maxZ = 40, y = 7 } } } }

local registered = {}
widgetHandler = {
  RegisterGlobal = function(_, name, fn) registered[name] = fn return true end,
  DeregisterGlobal = function(_, name) registered[name] = nil end,
}
-- Teams 0 (the player's, ally 0), 1 (ally 1) and 2 (Gaia); player 0 is on team 0, player 1 on team 1.
local boxes = { [0] = { 0, 0, 1000, 2000 }, [1] = { 0, 0, 8192, 8192 } }
starts = { [0] = { 500, 0, 900 }, [1] = { 7000, 0, 7100 }, [2] = { -100, -100, -100 } }
spectating, frame, markers, requested, commands, readyState = false, 40, {}, {}, {}, nil
modOptions = {}
Spring = {
  Echo = print,
  GetAllyTeamList = function() return { 0, 1, 2 } end,
  GetAllyTeamStartBox = function(ally) return unpack(boxes[ally] or {}) end,
  GetTeamList = function(ally) if ally then return { ally } end return { 0, 1, 2 } end,
  GetGaiaTeamID = function() return 2 end,
  GetTeamStartPosition = function(team) return unpack(starts[team]) end,
  GetTeamColor = function(team) return team * 0.5, 0.25, 1, 1 end,
  GetTeamInfo = function(team) return team, 0, false, false, "arm", team end,
  GetPlayerInfo = function(player) return "p", true, player == 9, player, player end,
  GetMyTeamID = function() return 0 end,
  GetMyAllyTeamID = function() return 0 end,
  GetMyPlayerID = function() return 0 end,
  GetModOptions = function() return modOptions end,
  GetGameRulesParam = function() return readyState end,
  RequestStartPosition = function(x, y, z, ready) requested[#requested + 1] = table.concat({ x, y, z, tostring(ready) }, ",") end,
  SendCommands = function(command) commands[#commands + 1] = command end,
  GetSpectatingState = function() return spectating end,
  GetGameFrame = function() return frame end,
  GetAllUnits = function() return { 10, 11, 12 } end,
  GetUnitDefID = function(id) return id == 12 and 3 or (id == 11 and 3 or 1) end,
  GetUnitShieldState = function(id) if id == 12 then return true, 250 end if id == 11 then return false, 2000 end end,
  GetUnitHealth = function(id) return unpack(healthOf[id] or {}) end,
  GetUnitIsCloaked = function(id) return cloakedUnits[id] end,
  GetTeamUnitsByDefs = function(team, ids) return unitsByDef[team] and unitsByDef[team][ids[1]] end,
  GetUnitStockpile = function(id) return unpack(stockOf[id] or {}) end,
  GetUnitWeaponState = function(_, weapon, key) return weapon == 2 and ({ reloadFrame = ready, reloadTime = 8 })[key] end,
  GetGroundHeight = function() return 12 end,
  GetAllFeatures = function() return { 1, 2, 3, 4, 5 } end,
  GetFeatureResources = function(id) return unpack(wrecksOf[id]) end,
  GetFeaturePosition = function(id) return wreckAt[id][1], 0, wreckAt[id][2] end,
  MarkerAddPoint = function(x, y, z, text, localOnly) markers[#markers + 1] = x .. "," .. y .. "," .. z .. "," .. tostring(localOnly) end,
}
-- Five wrecks: 1 and 2 close together (one field of 60 metal), 3 far away (200), 4 a tree (energy
-- only), 5 too little metal to count. Resources are metal, metal left, energy, energy left.
wrecksOf = { { 40, 40, 0, 0 }, { 20, 20, 0, 0 }, { 200, 200, 0, 0 }, { 0, 0, 300, 300 }, { 2, 2, 0, 0 } }
healthOf, cloakedUnits, stockOf, unitsByDef, ready = {}, {}, {}, {}, 0
wreckAt = { { 1000, 1000 }, { 1100, 1000 }, { 5000, 5000 }, { 3000, 3000 }, { 1050, 1050 } }
widget = {}
`;

// Runs the widget's file, starts it, and prints what its global says to each request; a request
// that starts with `!` is Lua run in the same place instead (a point drawn, the frame moved).
function ask(...requests) {
  const driver = `${PRELUDE}
local chunk = assert(loadfile(arg[1]))
setfenv(chunk, setmetatable({ widget = widget }, { __index = _G }))
chunk()
widget:Initialize()
for i = 1, #arg - 1 do
  local line = arg[i + 1]
  if line:sub(1, 1) == "!" then assert(loadstring(line:sub(2)))()
  else
    local text, why = registered["${DATA_SOURCE_GLOBAL}"](line)
    print(text or ("failed: " .. tostring(why)))
  end
end
widget:Shutdown()
print(registered["${DATA_SOURCE_GLOBAL}"] == nil and "removed" or "still there")`;
  const dir = mkdtempSync(join(tmpdir(), "data-source-"));
  writeFileSync(join(dir, "widget.lua"), DATA_SOURCE_WIDGET);
  writeFileSync(join(dir, "driver.lua"), driver);
  const run = spawnSync("lua5.1", [join(dir, "driver.lua"), join(dir, "widget.lua"), ...requests], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim().split("\n");
}

test("the widget lives in LuaUI's widget folder", () => {
  assert.equal(DATA_SOURCE_PATH, "LuaUI/Widgets/web_data_source.lua");
});

test("the unit definitions carry names, sizes, sensors and flags, and leave out what is zero", () => {
  const [units] = ask("units");
  const [mex, light] = JSON.parse(units).units;
  assert.deepEqual(mex, {
    building: true,
    extractsMetal: 0.001,
    id: 1,
    name: "armmex",
    pic: "ARMMEX.DDS",
    side: "arm",
    xsize: 6,
    zsize: 6,
  });
  assert.deepEqual(
    [light.side, light.radar, light.los, light.airLos, light.canMove],
    ["cor", 1200, 400, 600, true],
  );
});

test("a factory is marked, for the click that picks a unit inside it", () => {
  const units = JSON.parse(ask("units")[0] ?? "").units;
  assert.deepEqual(
    units.map((u) => u.factory ?? false),
    [false, false, true],
  );
});

test("a unit that hides its damage from its enemies is marked", () => {
  const units = JSON.parse(ask("units")[0] ?? "").units;
  assert.deepEqual(
    units.map((u) => u.hidesDamage ?? false),
    [false, true, false],
  );
});

test("a unit's weapons carry their range, type and what they can hit", () => {
  const light = JSON.parse(ask("units")[0] ?? "").units[1];
  assert.deepEqual(light.weapons, [
    { range: 300, type: "Cannon", ground: true },
    { range: 900, type: "MissileLauncher", air: true },
  ]);
});

test("the metal spots come from BAR's resource spot finder with the extractor radius", () => {
  const [spots] = ask("spots");
  assert.deepEqual(JSON.parse(spots), {
    extractorRadius: 100,
    isMetalMap: false,
    spots: [{ maxX: 30, maxZ: 40, minX: 0, minZ: 5, worth: 1500, x: 10, z: 20 }],
  });
});

test("the start boxes leave out a box that is the whole map, and Gaia's start", () => {
  const answer = JSON.parse(ask("startboxes")[0] ?? "");
  assert.deepEqual(answer.boxes, [
    { allyTeam: 0, color: [0, 0.25, 1], xmin: 0, xmax: 1000, zmin: 0, zmax: 2000 },
  ]);
  assert.deepEqual(
    answer.starts.map((start) => [start.team, start.allyTeam, start.x, start.z]),
    [
      [0, 0, 500, 900],
      [1, 1, 7000, 7100],
    ],
  );
  assert.deepEqual(answer.starts[1]?.color, [0.5, 0.25, 1]);
});

// The game's parser of the lobby's boxes: ally team 0's has five corners, ally team 1's four.
const lobbyBoxes = (explicit, wrap = "{ ParseBoxes = parse }") => `!VFS.Include = function()
  local function parse()
    local five = { { 0, 0, 1 }, { 1000, 0 }, { 1000, 1500 }, { 500, 2000 }, { 0, 2000 } }
    local four = { { 0, 0 }, { 9, 0 }, { 9, 9 }, { 0, 9 } }
    return { [0] = { boxes = { five } }, [1] = { boxes = { four } } }, "source", ${explicit}
  end
  return ${wrap}
end`;

const boxesAfter = (...steps) => JSON.parse(ask(...steps, "startboxes")[0] ?? "").boxes;

test("a box that is no rectangle has the outline the lobby gave the game", () => {
  assert.deepEqual(boxesAfter(lobbyBoxes(true))[0].outline, [
    [0, 0],
    [1000, 0],
    [1000, 1500],
    [500, 2000],
    [0, 2000],
  ]);
  assert.equal(boxesAfter(lobbyBoxes(true, "parse"))[0].outline.length, 5);
  assert.equal("outline" in boxesAfter(lobbyBoxes(false))[0], false);
});

const draw = (player, type, x, z, details = '""') =>
  `!widget:MapDrawCmd(${player}, "${type}", ${x}, 0, ${z}, ${details})`;

const marksAfter = (...steps) => JSON.parse(ask(...steps, "marks 0")[0] ?? "").marks;

test("a point is a mark with its frame, its drawer's colour and side", () => {
  const [answer] = ask(draw(0, "point", 100, 200), "marks 0").slice(0, 1);
  assert.deepEqual(JSON.parse(answer ?? ""), {
    frame: 40,
    last: 1,
    marks: [{ allyTeam: 0, color: [0, 0.25, 1], frame: 40, n: 1, type: "point", x: 100, z: 200 }],
  });
});

test("a shield is the unit's size and charge, as a fraction of its capacity", () => {
  const [answer] = ask("shields");
  assert.deepEqual(JSON.parse(answer ?? ""), {
    frame: 40,
    shields: [
      { charge: 1, height: 40, id: 11, on: false, radius: 550 },
      { charge: 0.25, height: 40, id: 12, on: true, radius: 550 },
    ],
  });
});

const statesAfter = (...steps) => JSON.parse(ask(...steps, "states")[0] ?? "");

test("the states name the paralysed units, with their percentage, and the cloaked ones", () => {
  const health =
    "!healthOf = { [10] = { 9, 100, 0 }, [11] = { 9, 100, 25 }, [12] = { 9, 200, 260 } }";
  const answer = statesAfter(health, "!cloakedUnits = { [10] = true, [12] = true }");
  assert.deepEqual([answer.paralysed, answer.cloaked], ["11 25 12 130", "10 12"]);
});

test("a unit just short of stunned is not named as stunned", () => {
  const health = "!healthOf = { [11] = { 9, 100, 99.5 }, [12] = { 9, 100, 100 } }";
  assert.equal(statesAfter(health).paralysed, "11 99 12 100");
});

test("a unit whose health LuaUI may not know is in no state", () => {
  const none = {
    shields: "",
    stockpiles: "",
    reloads: "",
    captures: "",
    reclaimed: "",
    resurrected: "",
  };
  assert.deepEqual(statesAfter(), { ...none, paralysed: "", cloaked: "" });
});

test("a unit being captured has its share", () => {
  assert.equal(statesAfter("!healthOf = { [10] = { 9, 100, 0, 0.305 } }").captures, "10 31");
});

test("a shield's charge is in percent, and 0 while it is off", () => {
  assert.equal(statesAfter("!unitsByDef = { [0] = { [3] = { 11, 12 } } }").shields, "11 0 12 25");
});

test("a stockpile is what is ready and the progress of the next, where the engine tells it", () => {
  const stock = "!unitsByDef, stockOf = { [0] = { [3] = { 12, 13 } } }, { [12] = { 2, 5, 0.5 } }";
  assert.equal(
    statesAfter("!Spring.GetUnitDefID = function() return 3 end", stock).stockpiles,
    "12 2.50",
  );
});

const RELOADING = "!Spring.GetUnitDefID = function() return 2 end";
const reloadsOf = (team, ...steps) =>
  statesAfter(RELOADING, `!unitsByDef = { [${team}] = { [2] = { 20 } } }`, ...steps).reloads;

test("a slow weapon reloads between two frames, and is left out once it is ready", () => {
  assert.equal(reloadsOf(0, "!ready = 200"), "20 -40 200");
  assert.equal(reloadsOf(0, "!ready = 40"), "");
});

test("another team's reload is only a spectator's to see", () => {
  assert.equal(reloadsOf(1, "!ready = 200"), "");
  const spectator = "!Spring.GetSpectatingState = function() return true, true end";
  assert.equal(reloadsOf(1, "!ready = 200", spectator), "20 -40 200");
});

const WRECKS = `!wrecksOf[1] = { 40, 40, 0, 0, 0.755 } wrecksOf[2] = { 20, 20, 0, 0, 1 }
Spring.GetFeatureHealth = function(id) return 9, 9, id == 2 and 0.3 or 0 end`.replaceAll("\n", " ");
const workOn = (id) => `!widget:FeatureReclaimStartedHealthbars(${id}, -1)`;

test("a wreck someone works on has what is left of it, or how far it is resurrected", () => {
  assert.equal(statesAfter(WRECKS).reclaimed, "");
  const answer = statesAfter(WRECKS, workOn(1), workOn(2));
  assert.deepEqual([answer.reclaimed, answer.resurrected], ["1 75", "2 30"]);
});

test("a wreck that is gone is forgotten", () => {
  const gone = "!widget:FeatureDestroyed(1)";
  assert.equal(statesAfter(WRECKS, workOn(1), gone).reclaimed, "");
});

test("a point's label comes without the engine's colour codes", () => {
  const [mark] = marksAfter(draw(0, "point", 1, 2, 'string.char(255, 1, 2, 3) .. "con pls"'));
  assert.equal(mark.label, "con pls");
});

test("a line has its two ends, an erasure its place", () => {
  const [line, erase] = marksAfter(draw(0, "line", 1, 2, "3, 0, 4"), draw(0, "erase", 5, 6, "100"));
  assert.deepEqual([line.type, line.x, line.z, line.x2, line.z2], ["line", 1, 2, 3, 4]);
  assert.deepEqual([erase.type, erase.x, erase.z], ["erase", 5, 6]);
  assert.equal("label" in erase, false);
});

test("a spectator's mark is white and of no side", () => {
  const [mark] = marksAfter(draw(9, "point", 3, 4));
  assert.deepEqual(mark.color, [1, 1, 1]);
  assert.equal("allyTeam" in mark, false);
});

test("marks come from the one asked after, and only the latest are kept", () => {
  const points = Array.from({ length: 1030 }, (_, i) => draw(0, "point", i, i));
  const [latest, all] = ask(...points, "marks 1029", "marks 0");
  assert.deepEqual(
    JSON.parse(latest ?? "").marks.map((m) => m.n),
    [1030],
  );
  assert.equal(JSON.parse(all ?? "").marks.length, 1024);
});

test("a ping draws a point at the ground's height, on the network", () => {
  const out = ask("ping 10 -20.5", "!print(markers[1])");
  assert.equal(out[0], '{"ok":true}');
  assert.equal(out[1], "10,12,-20.5,false");
});

test("a ping needs two numbers", () => {
  assert.deepEqual(ask("ping 10").slice(0, 1), ["failed: ping wants x and z"]);
});

test("an unknown request fails with its name", () => {
  assert.deepEqual(ask("nonsense").slice(0, 1), ["failed: unknown request nonsense"]);
});

test("the global is taken away when the widget shuts down", () => {
  assert.equal(ask("spots").at(-1), "removed");
});

const pregame = "!frame = 0";

test("the start boxes answer says whether this player places the start and is ready", () => {
  const answered = (...steps) => JSON.parse(ask(...steps, "startboxes")[0] ?? "");
  const { team, allyTeam, placing, ready } = answered(pregame);
  assert.deepEqual(
    { team, allyTeam, placing, ready },
    { team: 0, allyTeam: 0, placing: true, ready: false },
  );
  assert.equal(answered().placing, false);
  assert.equal(answered(pregame, "!spectating = true").placing, false);
  assert.equal(answered(pregame, "!Game.startPosType = 0").placing, false);
  assert.equal(answered(pregame, "!readyState = 1").ready, true);
});

// The start draft's state after `steps`: the draft gadget's messages to LuaUI ("hear ...", to our
// ally team 0 unless they say otherwise) and Lua run before the question.
function draftAfter(mode, ...steps) {
  const lua = steps.map((step) =>
    step.startsWith("hear ") ? `!widget:RecvLuaMsg("${step.slice(5)}")` : step,
  );
  const answer = JSON.parse(
    ask(pregame, `!modOptions.draft_mode = "${mode}"`, ...lua, "startboxes")[0] ?? "",
  );
  return answer.draft ?? null;
}

test("without a draft the answer says nothing of one", () => {
  assert.equal(draftAfter("disabled"), null);
});

test("in a draft no one places before the ally team has joined", () => {
  assert.deepEqual(draftAfter("random"), { canPlace: false });
  assert.deepEqual(draftAfter("random", "hear DraftOrderAllyTeamJoined 1"), { canPlace: false });
  assert.deepEqual(draftAfter("fair", "hear DraftOrderAllyTeamJoined 0"), { canPlace: true });
});

test("in an ordered draft the player waits for its turn, named, and then places", () => {
  // the order: player 5, then us (player 0), then player 7
  const ordered = ["hear DraftOrderAllyTeamJoined 0", "hear DraftOrderPlayersOrder 0 5 0 7"];
  assert.deepEqual(draftAfter("random", ...ordered, "hear DraftOrderPlayerTurn 0 1"), {
    canPlace: false,
    turn: "p",
  });
  assert.deepEqual(draftAfter("skill", ...ordered, "hear DraftOrderPlayerTurn 0 2"), {
    canPlace: true,
  });
  assert.deepEqual(draftAfter("random", ...ordered, "hear DraftOrderPlayerTurn 0 3"), {
    canPlace: true,
  });
  const otherTeams = ["hear DraftOrderPlayerTurn 0 1", "hear DraftOrderPlayerTurn 1 2"];
  assert.deepEqual(draftAfter("random", ...ordered, ...otherTeams), {
    canPlace: false,
    turn: "p",
  });
});

test("placing sends the start position at the ground's height, not ready", () => {
  const out = ask(pregame, "place 100 -20.5", "!print(requested[1])");
  assert.equal(out[0], '{"ok":true}');
  assert.equal(out[1], "100,12,-20.5,false");
});

test("placing needs two numbers and the pre-game", () => {
  assert.deepEqual(ask(pregame, "place 100").slice(0, 1), ["failed: place wants x and z"]);
  assert.deepEqual(ask("place 1 2").slice(0, 1), ["failed: no start to place now"]);
});

test("ready after placing sends the placed spot as ready", () => {
  const out = ask(pregame, "ready", "!print(requested[1])", "!print(#commands)");
  assert.deepEqual(out.slice(0, 3), ['{"ok":true,"placed":true}', "500,0,900,true", "0"]);
});

test("ready with nothing placed force-starts, and the spawn gadget chooses the spot", () => {
  const out = ask(
    pregame,
    "!starts[0] = { -1, -1, -1 }",
    "ready",
    "!print(commands[1])",
    "!print(#requested)",
  );
  assert.deepEqual(out.slice(0, 3), ['{"ok":true,"placed":false}', "forcestart", "0"]);
});

test("ready with nothing placed in a game on another server readies at the box's centre", () => {
  const out = ask(
    pregame,
    "!starts[0] = { -1, -1, -1 }",
    "!WG.webNetPlayer = true",
    "ready",
    "!print(requested[1])",
    "!print(#commands)",
  );
  assert.deepEqual(out.slice(0, 3), ['{"ok":true,"placed":false}', "500,12,1000,true", "0"]);
});

test("ready needs the pre-game", () => {
  assert.deepEqual(ask("ready").slice(0, 1), ["failed: no start to ready now"]);
});

test("a team still at the origin has not placed its start", () => {
  const answer = JSON.parse(ask("!starts[0] = { 0, 0, 0 }", "startboxes")[0] ?? "");
  assert.deepEqual(
    answer.starts.map((start) => start.team),
    [1],
  );
});

test("a building carries the ranges the engine's GUI draws while it is placed", () => {
  const gate = JSON.parse(ask("units")[0] ?? "").units[2];
  assert.deepEqual(
    [gate.buildDistance, gate.seismic, gate.sonarJammer, gate.sensorsSwitch, gate.kamikaze],
    [400, 1500, 300, true, 80],
  );
  assert.deepEqual(
    gate.weapons.map((w) => [w.shieldRadius, w.coverage]),
    [
      [350, undefined],
      [undefined, 2000],
    ],
  );
});

test("the reclaim request joins wrecks within 300 elmos into fields, largest first", () => {
  const [text] = ask("reclaim");
  const { metal, energy } = JSON.parse(text);
  assert.deepEqual(
    metal.map((f) => [f.value, f.count, f.x, f.z]),
    [
      [200, 1, 5000, 5000],
      [60, 2, 1033, 1000],
    ],
  );
  assert.deepEqual(
    energy.map((f) => [f.value, f.count]),
    [[300, 1]],
  );
});

test("a field's outline is the hull of its wrecks, padded: eight corners for one wreck", () => {
  const [text] = ask("reclaim");
  const [single, pair] = JSON.parse(text).metal;
  assert.equal(single.hull.length, 8);
  assert.ok(single.hull.every(([x, z]) => Math.hypot(x - 5000, z - 5000) > 55));
  const xs = pair.hull.map(([x]) => x);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [940, 1160]);
});
