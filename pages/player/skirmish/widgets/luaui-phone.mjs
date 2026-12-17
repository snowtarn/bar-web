// The phone part of our LuaUI data source (luaui-data-source.mjs): what the phone's own bars
// need from the engine, through its public Lua API only (Spring.GetActiveCmdDescs and the team,
// share and selection functions; no widget's state is read):
//
//   commands
//       the selection's commands as the GUI offers them, for the phone's command bar: [{id, type
//       (CMDTYPE), title, action, tooltip, disabled, state (a mode command's current index),
//       states (its names), radius}], without the building commands (BAR's grid menu has them) and
//       the ones BAR's order menu leaves out.
//   resources
//       this player's team: {team, metal, energy: {cur, stor, income, expense, share (the level
//       above which resources go to allies, 0 to 1)}, conv (the energy converters' level, 0 to 1),
//       wind {now, min, max} (the wind's strength, Spring.GetWind, and the map's range), tidal
//       (the map's tidal strength)}.
//   setshare <metal|energy> <0..1>, setconv <12..88>
//       the share slider and the converters' threshold, as BAR's top bar sets them.
//   players
//       every team: {team, ally (allyTeam), name, ai, dead, mine, colour [r, g, b], metal, energy
//       (an ally's stock, else absent)}.
//   shareto <team> <metal|energy> <amount>
//       gives resources to an ally (Spring.ShareResources).
//   groups
//       the size of each control group 1 to 9, in a list.
//   addgroup <n>, selgroup <n>
//       puts the selected units into control group n, or selects the group.
//   select idle | all | none
//       BAR's own selection actions (its key bindings' text, run through the engine's select);
//       none: nothing selected (as Escape does).
//   select idlebuilder
//       the next of this team's mobile builders with no orders (after the one selected, by unit
//       id), selected: {selected (0: none idle), at: [x, z]}, so the page can look there.

export const PHONE_LUA = `
local CMDTYPE_MODE, CMDTYPE_ICON = 5, 0
-- What BAR's order menu leaves out (gui_ordermenu.lua's hiddenCommands and hiddenCommandTypes;
-- the engine's own hidden flag is not used there, and a headless engine sets it on every
-- command), and the number input, which a phone cannot type.
local LEFT_OUT_IDS = {
  [CMD.LOAD_ONTO] = true, [CMD.SELFD] = true, [CMD.GATHERWAIT] = true, [CMD.SQUADWAIT] = true,
  [CMD.DEATHWAIT] = true, [CMD.TIMEWAIT] = true, [CMD.AUTOREPAIRLEVEL] = true,
  [39812] = true, [34922] = true,
}
local LEFT_OUT = { [17] = true, [18] = true, [21] = true, [23] = true }
local CMDTYPE_BUILDING = 20

local function modeOf(desc)
  local params = desc.params or {}
  local names = {}
  for i = 2, #params do names[#names + 1] = params[i] end
  return tonumber(params[1]) or 0, names
end

local function isBuilding(desc)
  return desc.type == CMDTYPE_BUILDING or desc.action:find("buildunit_", 1, true) == 1
end

local function shownCommand(desc)
  return desc.action and not desc.disabled and not LEFT_OUT_IDS[desc.id] and not LEFT_OUT[desc.type]
    and not isBuilding(desc)
end

local function commandOf(desc)
  local entry = {
    id = desc.id, type = desc.type, title = titleOf(desc), action = desc.action,
    tooltip = desc.tooltip, disabled = desc.disabled or nil,
  }
  if desc.type == CMDTYPE_MODE then
    entry.state, entry.states = modeOf(desc)
  elseif desc.params and #desc.params == 1 then
    entry.radius = tonumber(desc.params[1])
  end
  return entry
end

local function commands()
  local list = {}
  for _, desc in ipairs(Spring.GetActiveCmdDescs()) do
    if type(desc) == "table" and shownCommand(desc) then list[#list + 1] = commandOf(desc) end
  end
  return list
end

local function stock(team, name)
  local cur, stor, pull, income, expense, share = Spring.GetTeamResources(team, name)
  if not cur then return nil end
  return { cur = cur, stor = stor, income = income, expense = expense, share = share }
end

local function wind()
  local _, _, _, strength = Spring.GetWind()
  return { now = strength, min = Game.windMin, max = Game.windMax }
end

local function resources()
  local team = Spring.GetMyTeamID()
  return {
    team = team, metal = stock(team, "metal"), energy = stock(team, "energy"),
    conv = Spring.GetTeamRulesParam(team, "mmLevel"), wind = wind(), tidal = Game.tidal,
  }
end

local function resourceName(word)
  if word == "metal" or word == "energy" then return word end
end

local function setshare(argument)
  local name, value = argument:match("^(%a+)%s+([%d%.]+)$")
  name, value = resourceName(name), tonumber(value)
  if not (name and value) then return nil, "setshare wants metal or energy and a level" end
  value = math.max(0, math.min(1, value))
  Spring.SetShareLevel(name, value)
  return { share = value }
end

local function setconv(argument)
  local value = tonumber(argument)
  if not value then return nil, "setconv wants a level" end
  value = math.max(12, math.min(88, math.floor(value)))
  Spring.SendLuaRulesMsg(string.char(137) .. string.format("%i", value))
  return { conv = value }
end

local function nameOf(team, leader, ai)
  if ai then
    local _, name = Spring.GetAIInfo(team)
    return name or "AI"
  end
  return (Spring.GetPlayerInfo(leader, false)) or "Player"
end

local function playerOf(team, mine)
  local _, leader, dead, ai, _, ally = Spring.GetTeamInfo(team, false)
  local r, g, b = Spring.GetTeamColor(team)
  local entry = {
    team = team, ally = ally, name = nameOf(team, leader, ai), ai = ai or nil, dead = dead or nil,
    mine = team == mine or nil, colour = { r, g, b },
  }
  if Spring.AreTeamsAllied(team, mine) then
    entry.metal, entry.energy = stock(team, "metal"), stock(team, "energy")
  end
  return entry
end

local function players()
  local mine, list = Spring.GetMyTeamID(), {}
  for _, team in ipairs(Spring.GetTeamList()) do
    if team ~= Spring.GetGaiaTeamID() then list[#list + 1] = playerOf(team, mine) end
  end
  return list
end

local function shareto(argument)
  local team, name, amount = argument:match("^(%d+)%s+(%a+)%s+([%d%.]+)$")
  team, name, amount = tonumber(team), resourceName(name), tonumber(amount)
  if not (team and name and amount) then return nil, "shareto wants a team, a resource and an amount" end
  if not Spring.AreTeamsAllied(team, Spring.GetMyTeamID()) then return nil, "not an ally" end
  Spring.ShareResources(team, name, amount)
  return { shared = amount }
end

local function groups()
  local sizes = {}
  for n = 1, 9 do sizes[n] = Spring.GetGroupUnitsCount(n) or 0 end
  return sizes
end

local function groupNumber(argument)
  local n = tonumber(argument)
  if n and n >= 1 and n <= 9 and n == math.floor(n) then return n end
end

local function addgroup(argument)
  local n = groupNumber(argument)
  if not n then return nil, "addgroup wants 1 to 9" end
  local units = Spring.GetSelectedUnits()
  for _, id in ipairs(units) do Spring.SetUnitGroup(id, n) end
  return { added = #units }
end

local function selgroup(argument)
  local n = groupNumber(argument)
  if not n then return nil, "selgroup wants 1 to 9" end
  local units = Spring.GetGroupUnits(n)
  Spring.SelectUnitArray(units)
  return { selected = #units }
end

local SELECTIONS = {
  idle = "select AllMap+_Not_Builder_Idle+_ClearSelection_SelectAll+",
  all = "select AllMap++_ClearSelection_SelectAll+",
}

local function idleBuilders()
  local list = {}
  for _, unit in ipairs(Spring.GetTeamUnits(Spring.GetMyTeamID())) do
    local def = UnitDefs[Spring.GetUnitDefID(unit)]
    local mobileBuilder = def and def.isBuilder and not def.isFactory and def.canMove
    if mobileBuilder and Spring.GetUnitCommandCount(unit) == 0 then list[#list + 1] = unit end
  end
  table.sort(list)
  return list
end

-- The idle builder after the one selected (the first again past the last), selected.
local function nextIdleBuilder()
  local list = idleBuilders()
  if #list == 0 then return { selected = 0 } end
  local now = Spring.GetSelectedUnits()[1] or -1
  local unit = list[1]
  for _, u in ipairs(list) do
    if u > now then unit = u break end
  end
  Spring.SelectUnitArray({ unit })
  local x, _, z = Spring.GetUnitPosition(unit)
  return { selected = 1, at = { x, z } }
end

local function selectKind(argument)
  if argument == "idlebuilder" then return nextIdleBuilder() end
  if argument == "none" then
    Spring.SelectUnitArray({})
    return { ok = true }
  end
  local action = SELECTIONS[argument]
  if not action then return nil, "select wants idlebuilder, idle, all or none" end
  Spring.SendCommands(action)
  return { ok = true }
end

local PHONE_REQUESTS = {
  commands = commands, resources = resources, setshare = setshare, setconv = setconv,
  players = players, shareto = shareto, groups = groups, addgroup = addgroup,
  selgroup = selgroup, select = selectKind,
}
`;
