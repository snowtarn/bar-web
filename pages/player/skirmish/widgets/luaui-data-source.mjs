// Our LuaUI widget that gives the page the game's data from the engine, so that the page keeps
// no copy of BAR's data logic: the unit definitions with their weapons and sensors, and the
// metal spots as BAR's own resource spot finder has them (WG.resource_spot_finder, which the
// whitelist loads). The page asks through the live interface's command ring (a luaRequest
// message), the engine calls the Lua global `BarWebData` that the widget registers (through
// LuaUI's cross-script call), and the text it returns goes back in the answer ring
// (docs/snapshot.md, "Command channel" and "Answer ring").
//
// Requests: "units" (every unit definition), "spots" (the map's metal spots), "startboxes" (the
// ally teams' start boxes, the teams' start positions, whether this player is placing and ready,
// and in a start draft whether the player may place yet: luaui-draft.mjs),
// "shields" (the plasma shields: size, charge, on or off), "states" (the units paralysed, cloaked or being captured, and what their other bars show: luaui-unit-bars.mjs, and the wrecks' bars: luaui-wreck-bars.mjs), "unitmarks" (the units that are idle, wait, repeat, hold their fire or destroy themselves, luaui-unit-marks.mjs), "reclaim" (the wrecks' metal and energy gathered into fields, luaui-reclaim.mjs), "place <x> <z>" and "ready" (this player's start position and Ready, in the pre-game), "marks <n>"
// (the points, lines and erasures drawn on the map since the n-th: LuaUI's MapDrawCmd, kept here), "ping <x> <z>" (draws a
// point on the map as a player does; it comes back through "marks") and the orders' "placement" and
// "formation" (luaui-orders.mjs). An answer is JSON; a failure is `nil, message`
// (the engine logs it and the page's request fails).
//
// The widget is a file of the write directory (LuaUI/Widgets/), like the whitelist's handler,
// and its name is on the whitelist (luaui-mode.mjs). Fields that are zero or false are left out of the answers, which keeps the unit definitions
// about a third smaller.

import { DRAFT_LUA } from "./luaui-draft.mjs";
import { ORDERS_LUA } from "./luaui-orders.mjs";
import { PHONE_LUA } from "./luaui-phone.mjs";
import { RECLAIM_LUA } from "./luaui-reclaim.mjs";
import { UNIT_BARS_LUA } from "./luaui-unit-bars.mjs";
import { UNIT_MARKS_LUA } from "./luaui-unit-marks.mjs";
import { WRECK_BARS_LUA } from "./luaui-wreck-bars.mjs";

export const DATA_SOURCE_FILE = "web_data_source.lua";

export const DATA_SOURCE_PATH = `LuaUI/Widgets/${DATA_SOURCE_FILE}`;

export const DATA_SOURCE_GLOBAL = "BarWebData";

export const DATA_SOURCE_WIDGET = `function widget:GetInfo()
  return {
    name = "Web data source",
    desc = "Answers the page's requests for game data: unit definitions, metal spots, start boxes, map marks",
    author = "bar-web",
    license = "GNU GPL, v2 or later",
    layer = -1000000,
    enabled = true,
  }
end

local GLOBAL = "${DATA_SOURCE_GLOBAL}"
-- BAR's JSON (LuaUI's init.lua loads it as the global Json; it does not load in a widget's own environment).
local Json = Json or VFS.Include("common/luaUtilities/json.lua")

-- The sides' name prefixes ("arm", "cor", "leg") from the game's own list.
local function sidePrefixes()
  local ok, sides = pcall(VFS.Include, "gamedata/sides_enum.lua")
  return ok and type(sides) == "table" and sides or {}
end
local SIDES = sidePrefixes()

local function sideOf(name)
  for _, prefix in pairs(SIDES) do
    if name:sub(1, #prefix) == prefix then return prefix end
  end
end

-- A number that is not zero, or nil (a zero field is left out of the answer).
local function nonzero(value)
  if value and value ~= 0 then return value end
end

local function weaponOf(slot)
  local def = WeaponDefs[slot.weaponDef]
  return {
    range = def.range,
    type = def.type,
    ground = def.canAttackGround or nil,
    air = slot.onlyTargets and slot.onlyTargets.vtol or nil,
    water = def.waterWeapon or nil,
    manual = def.manualFire or nil,
    shield = def.isShield or nil,
    shieldRadius = def.isShield and nonzero(def.shieldRadius) or nil,
    coverage = def.interceptor ~= 0 and nonzero(def.coverageRange) or nil,
  }
end

local function weaponsOf(def)
  local weapons = {}
  for _, slot in pairs(def.weapons) do weapons[#weapons + 1] = weaponOf(slot) end
  return #weapons > 0 and weapons or nil
end

local function unitOf(id, def)
  return {
    id = id,
    name = def.name,
    side = sideOf(def.name),
    pic = def.buildpicname,
    xsize = def.xsize,
    zsize = def.zsize,
    radar = nonzero(def.radarDistance),
    sonar = nonzero(def.sonarDistance),
    jammer = nonzero(def.radarDistanceJam),
    los = nonzero(def.sightDistance),
    airLos = nonzero(def.airLosRadius),
    building = def.isBuilding or nil,
    builder = def.isBuilder or nil,
    factory = def.isFactory or nil,
    canMove = def.canMove or nil,
    hidesDamage = def.hideDamage or nil,
    extractsMetal = nonzero(def.extractsMetal),
    buildDistance = def.isBuilder and nonzero(def.buildDistance) or nil,
    seismic = nonzero(def.seismicDistance),
    sonarJammer = nonzero(def.sonarDistanceJam),
    sensorsSwitch = (def.onOffable or def.activateWhenBuilt) or nil,
    kamikaze = nonzero(def.kamikazeDistance),
    weapons = weaponsOf(def),
  }
end

local function units()
  local list = {}
  for id, def in pairs(UnitDefs) do list[#list + 1] = unitOf(id, def) end
  table.sort(list, function(a, b) return a.id < b.id end)
  return { units = list }
end

local function spotOf(spot)
  return { x = spot.x, z = spot.z, worth = spot.worth,
    minX = spot.minX, maxX = spot.maxX, minZ = spot.minZ, maxZ = spot.maxZ }
end

local function spots()
  local finder = WG.resource_spot_finder
  if not finder then return nil, "no resource spot finder" end
  local list = {}
  for i, spot in ipairs(finder.metalSpotsList or {}) do list[i] = spotOf(spot) end
  return { extractorRadius = Game.extractorRadius, isMetalMap = finder.isMetalMap or false, spots = list }
end

-- The ally teams' start boxes (a box that is the whole map is none) and each team's start position.
-- The colour of an ally team's first team: its box's, before any team has placed its start.
local function colourOfAllyTeam(allyTeam)
  local team = Spring.GetTeamList(allyTeam)[1]
  if not team then return { 1, 1, 1 } end
  local r, g, b = Spring.GetTeamColor(team)
  return { r, g, b }
end

local BOXES_FILE = "luarules/gadgets/include/startbox_utilities.lua"

-- The file's parser: older games' file is the parser itself. Under pcall the file would run without
-- the widget's environment, which has the Json it reads.
local function boxParser()
  local env = setmetatable({ Json = Json }, { __index = getfenv(1) })
  local ok, file = pcall(VFS.Include, BOXES_FILE, env)
  if not ok then return nil end
  return type(file) == "table" and file.ParseBoxes or file
end

-- The outlines of the boxes that are not rectangles, by ally team, as the game itself reads them
-- (none when the lobby sent none: the engine's rectangles then count).
local function readOutlines()
  local parsed, config, _, explicit = pcall(boxParser())
  if not parsed or not explicit then return {} end
  local outlines = {}
  for allyTeam, entry in pairs(config) do
    local corners = entry.boxes[1]
    if corners and #corners > 4 then outlines[allyTeam] = corners end
  end
  return outlines
end

local outlines
local function outlineOf(allyTeam)
  outlines = outlines or readOutlines()
  local corners = outlines[allyTeam]
  if not corners then return nil end
  local points = {}
  for i, corner in ipairs(corners) do points[i] = { corner[1], corner[2] } end
  return points
end

local function boxesOf()
  local boxes = {}
  for _, allyTeam in ipairs(Spring.GetAllyTeamList()) do
    local xmin, zmin, xmax, zmax = Spring.GetAllyTeamStartBox(allyTeam)
    local whole = xmin and xmin <= 0 and zmin <= 0 and xmax >= Game.mapSizeX and zmax >= Game.mapSizeZ
    if xmin and not whole then
      boxes[#boxes + 1] = { allyTeam = allyTeam, xmin = xmin, zmin = zmin, xmax = xmax, zmax = zmax,
        color = colourOfAllyTeam(allyTeam), outline = outlineOf(allyTeam) }
    end
  end
  return boxes
end

local function startOf(team)
  local x, _, z = Spring.GetTeamStartPosition(team)
  -- A team that has not placed its start has none: the engine says (-1, -1, -1) or the origin.
  if not x or x < 0 or (x == 0 and z == 0) then return nil end
  local r, g, b = Spring.GetTeamColor(team)
  local _, _, _, _, _, allyTeam = Spring.GetTeamInfo(team, false)
  return { team = team, allyTeam = allyTeam, x = x, z = z, color = { r, g, b } }
end

local function startsOf()
  local starts = {}
  for _, team in ipairs(Spring.GetTeamList()) do
    local start = team ~= Spring.GetGaiaTeamID() and startOf(team)
    if start then starts[#starts + 1] = start end
  end
  return starts
end

-- The pre-game where this player places the start (the script's startpostype 2, as in BAR's lobby).
local CHOOSE_IN_GAME = 2

local function placing()
  return Game.startPosType == CHOOSE_IN_GAME and Spring.GetGameFrame() == 0
    and not Spring.GetSpectatingState()
end

-- BAR's ready states (game_initial_spawn.lua): the player pressed Ready, or was forced to.
local function isReady()
  local state = Spring.GetGameRulesParam("player_" .. Spring.GetMyPlayerID() .. "_readyState")
  return state == 1 or state == 2
end

${DRAFT_LUA}
local function startboxes()
  return {
    draft = draftState(),
    boxes = boxesOf(),
    starts = startsOf(),
    placing = placing(),
    ready = isReady(),
    team = Spring.GetMyTeamID(),
    allyTeam = Spring.GetMyAllyTeamID(),
  }
end

-- Places this player's start as a click on the map does (the engine's start position message; the
-- game's gadget refuses a spot outside the box or off the land, and the answer does not say).
local function place(argument)
  local x, z = argument:match("^(%-?[%d.]+)%s+(%-?[%d.]+)$")
  if not x then return nil, "place wants x and z" end
  if not placing() then return nil, "no start to place now" end
  Spring.RequestStartPosition(tonumber(x), Spring.GetGroundHeight(x, z), tonumber(z), false)
  return { ok = true }
end

-- The centre of this player's start box, with the ready flag (a player of a game on another
-- server: only the game server's host may force the start).
local function readyAtBoxCentre()
  local xmin, zmin, xmax, zmax = Spring.GetAllyTeamStartBox(Spring.GetMyAllyTeamID())
  if not xmin then return end
  local x, z = (xmin + xmax) / 2, (zmin + zmax) / 2
  Spring.RequestStartPosition(x, Spring.GetGroundHeight(x, z), z, true)
end

-- Says this player is ready at the spot placed. With none placed the engine's force start readies
-- the player, and BAR's spawn gadget chooses the spot in the box (its guess, as for an absent
-- player); in a game on another server (WG.webNetPlayer, luaui-net-player.mjs) the box's centre.
local function ready()
  if not placing() then return nil, "no start to ready now" end
  local x, y, z = Spring.GetTeamStartPosition(Spring.GetMyTeamID())
  local placed = x ~= nil and x >= 0
  if placed then
    Spring.RequestStartPosition(x, y, z, true)
  elseif WG.webNetPlayer then
    readyAtBoxCentre()
  else
    Spring.SendCommands("forcestart")
  end
  return { ok = true, placed = placed }
end

-- What was drawn on the map (points, lines and erasures), the latest MARKS_KEPT, numbered from 1.
local MARKS_KEPT = 1024
local marks = {}
local markCount = 0
local COLOUR_CODE = string.char(255) .. "..." -- the engine's, inside a text

-- As the engine draws them, a spectator's marks are white; they are of no ally team.
local function authorOf(playerID)
  local _, _, spectator, team, allyTeam = Spring.GetPlayerInfo(playerID, false)
  if spectator then return { 1, 1, 1 } end
  if not team then return nil end
  local r, g, b = Spring.GetTeamColor(team)
  return { r, g, b }, allyTeam
end

local function markOf(kind, x, z)
  return { n = markCount, type = kind, x = x, z = z, frame = Spring.GetGameFrame() }
end

-- What is given: the player's label, or a line's other end.
local function addDetails(mark, given, z2)
  if mark.type == "line" then mark.x2, mark.z2 = given, z2 end
  if mark.type == "point" and given and given ~= "" then mark.label = given:gsub(COLOUR_CODE, "") end
end

-- The engine tells only what this player may see: its allies' marks, or every one when spectating.
function widget:MapDrawCmd(playerID, kind, x, _, z, given, _, z2)
  local color, allyTeam = authorOf(playerID)
  if not color then return end
  markCount = markCount + 1
  local mark = markOf(kind, x, z)
  mark.color, mark.allyTeam = color, allyTeam
  addDetails(mark, given, z2)
  marks[markCount] = mark
  marks[markCount - MARKS_KEPT] = nil
end

local function markList(since)
  local list = {}
  for n = math.max(since, markCount - MARKS_KEPT) + 1, markCount do list[#list + 1] = marks[n] end
  return list
end

local function markAnswer(argument)
  return { frame = Spring.GetGameFrame(), last = markCount, marks = markList(tonumber(argument) or 0) }
end

local function ping(argument)
  local x, z = argument:match("^(%-?[%d.]+)%s+(%-?[%d.]+)$")
  if not x then return nil, "ping wants x and z" end
  Spring.MarkerAddPoint(tonumber(x), Spring.GetGroundHeight(x, z), tonumber(z), "", false)
  return { ok = true }
end

-- The plasma shields: the units whose definition has a shield (BAR's customParams, as its shield
-- effects gadget reads them), each with its charge as a fraction of the capacity and whether it
-- is on (Spring.GetUnitShieldState). Their places are the renderer's.
local shieldDefs = {}
for id, def in pairs(UnitDefs) do
  local params = def.customParams or {}
  local radius, power = tonumber(params.shield_radius), tonumber(params.shield_power)
  if radius and power and power > 0 then
    shieldDefs[id] = { radius = radius, power = power, height = tonumber(params.shield_emit_height) or 0 }
  end
end

local function shieldOf(id, shield)
  local enabled, charge = Spring.GetUnitShieldState(id)
  if charge == nil then return nil end
  local fraction = math.max(0, math.min(1, charge / shield.power))
  return { id = id, radius = shield.radius, height = shield.height, on = enabled or false, charge = fraction }
end

local function shields()
  local list = {}
  for _, id in ipairs(Spring.GetAllUnits()) do
    local shield = shieldDefs[Spring.GetUnitDefID(id)]
    local entry = shield and shieldOf(id, shield)
    if entry then list[#list + 1] = entry end
  end
  return { frame = Spring.GetGameFrame(), shields = list }
end

-- The units that are paralysed (paralyse damage in percent of the maximum health, stunned from
-- 100), those being captured (percent) and those that are cloaked, as LuaUI may know them. They
-- can be thousands, so each list is one text of numbers: "id percent id percent ..." and
-- "id id ...". With them what the units' other bars show.
-- A percentage is rounded up, but never to 100 for a unit that is not yet stunned.
local function paralysisOf(most, paralysis)
  if not paralysis or paralysis <= 0 or most <= 0 then return nil end
  local percent = math.ceil(100 * paralysis / most)
  if paralysis < most then return math.min(percent, 99) end
  return percent
end

${UNIT_BARS_LUA}
${WRECK_BARS_LUA}

local function states()
  local paralysed, cloaked, captures = {}, {}, {}
  for _, id in ipairs(Spring.GetAllUnits()) do
    local _, most, paralysis, capture = Spring.GetUnitHealth(id)
    local percent = paralysisOf(most, paralysis)
    if percent then paralysed[#paralysed + 1] = id .. " " .. percent end
    if capture and capture > 0 then captures[#captures + 1] = id .. " " .. math.ceil(100 * capture) end
    if Spring.GetUnitIsCloaked(id) then cloaked[#cloaked + 1] = id end
  end
  local answer = unitBars()
  answer.paralysed = table.concat(paralysed, " ")
  answer.captures = table.concat(captures, " ")
  answer.cloaked = table.concat(cloaked, " ")
  wreckBars(answer)
  return answer
end

${UNIT_MARKS_LUA}
${ORDERS_LUA}
${RECLAIM_LUA}
${PHONE_LUA}
local REQUESTS = {
  units = units, spots = spots, startboxes = startboxes, marks = markAnswer, ping = ping,
  place = place, ready = ready, shields = shields, states = states,
}
for name, request in pairs(MARK_REQUESTS) do REQUESTS[name] = request end
for name, request in pairs(ORDER_REQUESTS) do REQUESTS[name] = request end
for name, request in pairs(RECLAIM_REQUESTS) do REQUESTS[name] = request end
for name, request in pairs(PHONE_REQUESTS) do REQUESTS[name] = request end

-- The text of the answer to a request, or nil and why not.
local function answer(request)
  local name, argument = tostring(request):match("^(%S+)%s*(.*)$")
  local build = REQUESTS[name]
  if not build then return nil, "unknown request " .. tostring(request) end
  local ok, data, why = pcall(build, argument)
  if not ok then return nil, data end
  if data == nil then return nil, why end
  return Json.encode(data)
end

function widget:Initialize()
  if not widgetHandler:RegisterGlobal(GLOBAL, answer) then
    Spring.Echo("Web data source: the global " .. GLOBAL .. " is taken")
    widgetHandler:RemoveWidget()
  end
end

function widget:Shutdown()
  widgetHandler:DeregisterGlobal(GLOBAL)
end
`;
