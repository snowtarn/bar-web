// The marks part of our LuaUI data source (luaui-data-source.mjs): what the small pictures BAR's
// widgets draw over units say (gui_unit_idlebuilder_icons, gui_unit_wait_icons,
// gui_unit_repeat_icon, gui_unit_firestate_icons, gui_selfd_icons and gui_rank_icons_gl4), each shown to those BAR
// shows it to.
//
//   unitmarks
//       one text, "id marks id marks ...", a unit's marks being letters:
//       z  an idle builder, for 8 seconds or more        this player's own units
//       w  waiting                                       this player's own units
//       h  holds its fire, f returns it only, as the     this player and allies
//          player told it to (not a widget)
//       r  repeats its orders                            allied units, all to a spectator
//       s  about to destroy itself, with the seconds     allied units, all to a spectator
//          left, or s alone: once its orders are done
//       x  has a rank above the first, with the rank    allied units, all to a spectator, but
//                                                       not Raptors or Scavengers
//
// A request looks at units given an order since the last, at those that count down, and at a slice
// of all: with thousands of units a look at each every time would hold the game up.

export const UNIT_MARKS_LUA = `
local SLICE = 250 -- units a request looks at, and as many of those with new orders
local IDLE_FRAMES = 8 * 30
local FIRE_MARKS = { [0] = "h", [1] = "f", [2] = "f" } -- by the state of BAR's custom_firestate_defs.lua

-- Which marks a definition's units can have, as BAR's widgets choose them.
local function isBuilder(def, params)
  return (def.buildSpeed or 0) > 0 and (def.canAssist or (def.buildOptions or {})[1] ~= nil)
    and not def.name:find("spy") and not def.name:find("infestor")
    and not params.isairbase and params.virtualunit ~= "1"
end

local function stocksShots(def)
  for _, slot in pairs(def.weapons) do
    local weapon = WeaponDefs[slot.weaponDef]
    if weapon and weapon.stockpile and (weapon.interceptor or 0) == 0 then return true end
  end
  return false
end

local function markDefOf(def)
  local params = def.customParams or {}
  return {
    builder = isBuilder(def, params),
    factory = def.isFactory or false,
    waits = not params.removewait,
    repeats = def.canMove or def.isFactory or stocksShots(def),
    fires = next(def.weapons) ~= nil and not def.isFactory and not params.drone,
    destructs = not def.name:find("droppod"),
    ranks = not params.drone,
  }
end

local markDefs = {}
for id, def in pairs(UnitDefs) do markDefs[id] = markDefOf(def) end

local marksOf = {} -- unit -> its letters
local ordered = {} -- the units given an order since the last request
local counting = {} -- those about to destroy themselves
local queuedSelfD = {} -- those told to once their orders are done
local chosenFire = {} -- unit -> the fire state its player chose
local idleSince = {} -- builder -> the frame it was first seen idle
local slice, sliceAt = {}, 0

-- BAR tells a player's own choice of a fire state from a widget's by this file; games before it
-- have no such mark.
local function included(file)
  local ok, result = pcall(VFS.Include, file, getfenv(1))
  return ok and type(result) == "table" and result or nil
end
local fireCommands = included("luaui/Include/user_firestate_commands.lua")
local fireDefs = included("modules/custom_firestate_defs.lua")

local function firstCommand(id, def)
  if not def.factory then return (Spring.GetUnitCurrentCommand(id)) end
  local first = (Spring.GetFactoryCommands(id, 1) or {})[1]
  return first and first.id
end

local function hasNoOrders(id, def)
  local tasks = WG.InIdleWorkerTask
  if tasks and tasks[id] then return true end
  local count = def.factory and Spring.GetFactoryCommandCount or Spring.GetUnitCommandCount
  return count(id) == 0
end

local function isIdle(id, def)
  if not def.builder or not hasNoOrders(id, def) or Spring.GetUnitIsBeingBuilt(id) then
    idleSince[id] = nil
    return false
  end
  local now = Spring.GetGameFrame()
  idleSince[id] = idleSince[id] or now
  return now - idleSince[id] >= IDLE_FRAMES
end

local function ordersMark(id, def)
  if def.waits and firstCommand(id, def) == CMD.WAIT then return "w" end
  return isIdle(id, def) and "z" or ""
end

local function fireMark(id, def)
  local chosen = chosenFire[id]
  if not chosen or not def.fires or fireDefs.getUnitUserFirestate(id) ~= chosen then return "" end
  return FIRE_MARKS[chosen] or ""
end

local function repeatMark(id, def)
  if not def.repeats then return "" end
  local _, _, _, repeats = Spring.GetUnitStates(id, false, true)
  return repeats and "r" or ""
end

local function selfDIsQueued(id)
  if not queuedSelfD[id] then return false end
  for _, command in ipairs(Spring.GetUnitCommands(id, -1) or {}) do
    if command.id == CMD.SELFD then return true end
  end
  queuedSelfD[id] = nil
  return false
end

-- BAR counts the engine's countdown, which is in half seconds.
local function selfDMark(id, def)
  local left = Spring.GetUnitSelfDTime(id) or 0
  counting[id] = left > 0 or nil
  if not def.destructs or Spring.GetUnitTransporter(id) then return "" end
  if left > 0 then return "s" .. math.min(9, math.ceil(left / 2)) end
  return selfDIsQueued(id) and "s" or ""
end

-- BAR's 16 ranks: the last at an experience of 0.8.
local RANKS = 16
local function isHorde(team)
  local ai = Spring.GetTeamLuaAI(team) or ""
  return ai:find("Scavengers") ~= nil or ai:find("Raptors") ~= nil
end

local function rankMark(id, def)
  if not def.ranks or isHorde(Spring.GetUnitTeam(id)) then return "" end
  local rank = math.ceil((Spring.GetUnitExperience(id) or 0) * (RANKS - 1) / 0.8)
  return rank > 1 and "x" .. math.min(rank, RANKS) or ""
end

local function lookAt(id, ownTeam)
  local def = markDefs[Spring.GetUnitDefID(id)]
  if not def then marksOf[id] = nil return end
  local own = Spring.GetUnitTeam(id) == ownTeam and ordersMark(id, def) or ""
  local marks = selfDMark(id, def) .. own .. fireMark(id, def) .. repeatMark(id, def)
    .. rankMark(id, def)
  marksOf[id] = marks ~= "" and marks or nil
end

local function markedUnits()
  local _, fullView = Spring.GetSpectatingState()
  if fullView then return Spring.GetAllUnits() end
  local units = {}
  for _, team in ipairs(Spring.GetTeamList(Spring.GetMyAllyTeamID())) do
    for _, id in ipairs(Spring.GetTeamUnits(team) or {}) do units[#units + 1] = id end
  end
  return units
end

local function lookAtOrdered(ownTeam)
  for id in pairs(counting) do ordered[id] = true end
  local looks = 0
  for id in pairs(ordered) do
    if looks == SLICE then return end
    looks = looks + 1
    ordered[id] = nil
    lookAt(id, ownTeam)
  end
end

-- The next units of the round; a round over all of them starts anew at its end.
local function lookAtSlice(ownTeam)
  if sliceAt >= #slice then slice, sliceAt = markedUnits(), 0 end
  local last = math.min(sliceAt + SLICE, #slice)
  for i = sliceAt + 1, last do lookAt(slice[i], ownTeam) end
  sliceAt = last
end

local function unitMarks()
  local ownTeam = not Spring.GetSpectatingState() and Spring.GetMyTeamID() or nil
  lookAtOrdered(ownTeam)
  lookAtSlice(ownTeam)
  local list = {}
  for id, marks in pairs(marksOf) do list[#list + 1] = id .. " " .. marks end
  return { marks = table.concat(list, " ") }
end

local function noteFireState(id, command, params)
  if not fireCommands or not fireDefs or Spring.GetSpectatingState() then return end
  if command ~= CMD.FIRE_STATE and command ~= GameCMD.USER_FIRESTATE then return end
  local state, byPlayer = fireCommands.decodeFirestateUnitCommand(command, params, id)
  if byPlayer then chosenFire[id] = state end
end

function widget:UnitCommand(id, _, _, command, params, options)
  ordered[id] = true
  if command == CMD.SELFD and options.shift then queuedSelfD[id] = true end
  noteFireState(id, command, params)
end

local function forgetUnit(_, id)
  for _, known in ipairs({ marksOf, ordered, counting, queuedSelfD, chosenFire, idleSince }) do
    known[id] = nil
  end
end
widget.UnitDestroyed = forgetUnit
widget.UnitGiven = forgetUnit
widget.UnitTaken = forgetUnit
widget.CrashingAircraft = forgetUnit

local MARK_REQUESTS = { unitmarks = unitMarks }
`;
