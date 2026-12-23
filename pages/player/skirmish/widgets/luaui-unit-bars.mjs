// The bars part of our LuaUI data source (luaui-data-source.mjs), for its "states" answer: what
// BAR's health bars widget (gui_healthbars_gl4.lua) shows beside health, construction and
// paralysis. Each list is one text of numbers:
//
//   shields      "id percent ...": the charge, 0 when the shield is off (reactive armour too, as
//                in BAR), of every unit in sight
//   stockpiles   "id value ...": how many are ready plus the progress of the next, the ally team's
//   reloads      "id from until ...": the frames between which the slowest weapon reloads if that
//                takes over 5 seconds, this player's own units
//
// A spectator with the full view has every team's. The engine tells a player no more than that.
// Only the units of definitions that have such a bar are asked for, never every unit.

export const UNIT_BARS_LUA = `
local SLOW_RELOAD = 5 -- seconds: BAR's gadget tells its widget of slower weapons only
local FRAMES_PER_SECOND = 30

local function shieldPowerOf(def)
  local weapon = def.shieldWeaponDef and WeaponDefs[def.shieldWeaponDef]
  local power = weapon and weapon.shieldPower or 0
  return power > 1 and power or nil
end

local function armourOf(def)
  local params = def.customParams or {}
  return params.reactive_armor_restore and tonumber(params.reactive_armor_health)
end

-- The number of the weapon that reloads slowest, if that is slow.
local function slowWeaponOf(def)
  local slowest, number = SLOW_RELOAD, nil
  for i, slot in pairs(def.weapons) do
    local weapon = WeaponDefs[slot.weaponDef]
    local reload = weapon and weapon.reload or 0
    if reload > slowest then slowest, number = reload, i end
  end
  return number
end

-- The definitions for which valueOf gives something: their ids in a list, and the values by id.
local function defsWith(valueOf)
  local ids, values = {}, {}
  for id, def in pairs(UnitDefs) do
    local value = valueOf(def)
    if value then ids[#ids + 1], values[id] = id, value end
  end
  return { ids = ids, values = values }
end

local barDefs = {
  shield = defsWith(shieldPowerOf),
  armour = defsWith(function(def) return not shieldPowerOf(def) and armourOf(def) end),
  stockpile = defsWith(function(def) return def.canStockpile end),
  reload = defsWith(slowWeaponOf),
}

-- What entryOf(unit, its definition's value) gives for each unit of these teams, as one text.
local function barList(teams, defs, entryOf)
  local list = {}
  for _, team in ipairs(teams) do
    for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, defs.ids) or {}) do
      local value = defs.values[Spring.GetUnitDefID(id)]
      local entry = value and entryOf(id, value)
      if entry then list[#list + 1] = id .. " " .. entry end
    end
  end
  return table.concat(list, " ")
end

local function shieldEntry(id, power)
  local on, charge = Spring.GetUnitShieldState(id)
  if not charge then return nil end
  return (on == false or on == 0) and 0 or math.floor(100 * charge / power)
end

local function armourEntry(id, most)
  local left = Spring.GetUnitRulesParam(id, "reactiveArmorHealth")
  return left and math.floor(100 * left / most)
end

local function stockpileEntry(id)
  local ready, _, progress = Spring.GetUnitStockpile(id)
  return ready and string.format("%.2f", ready + math.min(progress or 0, 0.99))
end

local function reloadEntry(id, weapon)
  local ready = Spring.GetUnitWeaponState(id, weapon, "reloadFrame")
  if not ready or ready <= Spring.GetGameFrame() then return nil end
  local seconds = Spring.GetUnitWeaponState(id, weapon, "reloadTime")
  return math.floor(ready - FRAMES_PER_SECOND * seconds) .. " " .. ready
end

local function ownTeams(teams)
  local _, fullView = Spring.GetSpectatingState()
  return fullView and teams or { Spring.GetMyTeamID() }
end

local function unitBars()
  local teams = Spring.GetTeamList()
  local shields = barList(teams, barDefs.shield, shieldEntry)
  local armours = barList(teams, barDefs.armour, armourEntry)
  return {
    shields = shields .. (shields ~= "" and armours ~= "" and " " or "") .. armours,
    stockpiles = barList(teams, barDefs.stockpile, stockpileEntry),
    reloads = barList(ownTeams(teams), barDefs.reload, reloadEntry),
  }
end
`;
