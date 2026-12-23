// The orders part of our LuaUI data source (luaui-data-source.mjs): what the page needs to show
// and give the orders that BAR's world-space widgets and the engine's GUI handle in BAR, with the
// engine's and BAR's own logic, so the page keeps no copy of game rules:
//
//   placement <def> <x1> <z1> <x2> <z2> [<unit>]
//       where building <def> would go for a press at (x1, z1) and the pointer at (x2, z2), over
//       <unit> if any: the engine GUI's places (CGuiHandler::GetBuildPositions: one, or with the
//       queue key a line, a filled or hollow rectangle with Alt and Alt+Ctrl, a straight line with
//       Ctrl, or with Ctrl a ring around the unit or queued building under the pointer), each on the
//       engine's build grid (Spring.Pos2BuildPos) and tested (Spring.TestBuildOrder: 0 blocked,
//       1 mobile units in the way, 2 a feature to reclaim, 3 free), with the GUI's facing. An
//       extractor snaps to the nearest free resource spot as BAR's cmd_extractor_snap.lua snaps it
//       (one place; `snap` is the pointer's own place, where BAR draws its line from).
//   extractor <def> <x> <z>
//       gives the snapped extractor as BAR's snap does on a click (the resource spot builder's
//       ApplyPreviewCmds); {given: false} when it does not snap there.
//   command <id>
//       the selection's command <id> as the GUI offers it: {id, type (CMDTYPE), name, action, title, radius (an area's largest)}.
//   formation start <command> <x> <z> | add <x> <z> ... | end <x> <z> | cancel
//       a formation line drawn on the ground with the right button, handed to BAR's own custom
//       formations (cmd_customformations2.lua's WG.customformations, the external API it offers
//       its picture-in-picture window), which assigns the selected units their places and gives
//       the orders.
//
// The page gives a line's places itself, one order each through the engine's GUI path (as the
// GUI gives a line: LuaUI's CommandNotify first, where BAR's build widgets take theirs): a user
// widget such as this one has no CommandNotify of BAR's handler.
//
// The modifier keys are the page's: a request carries them and the engine holds them while LuaUI
// answers (Spring.GetModKeyState). The Lua is a chunk of the widget's file.

export const ORDERS_LUA = `
local SQUARE = 8

-- A building's footprint in squares, x and z swapped when it faces east or west.
local function footprintOf(def, facing)
  if facing % 2 == 1 then return def.zsize, def.xsize end
  return def.xsize, def.zsize
end

-- The place on the build grid for a point, as the engine snaps it: {x, y, z, facing}.
local function snapped(defID, x, z, facing)
  local bx, by, bz = Spring.Pos2BuildPos(defID, x, 0, z, facing)
  return { bx, by, bz, facing }
end

-- The buildings the selected units have queued: {def, x, z, facing} each.
local function queuedBuildings()
  local queued = {}
  for _, id in ipairs(Spring.GetSelectedUnits()) do
    for _, cmd in ipairs(Spring.GetUnitCommands(id, -1) or {}) do
      local p = cmd.params
      if cmd.id < 0 and #p == 4 then queued[#queued + 1] = { -cmd.id, p[1], p[3], p[4] } end
    end
  end
  return queued
end

-- Whether queueing the place would cancel a queued building (CCommandAI::GetCancelQueued).
local function cancelsQueued(queued, defID, place)
  local xs, zs = footprintOf(UnitDefs[defID], place[4])
  for _, q in ipairs(queued) do
    local qxs, qzs = footprintOf(UnitDefs[q[1]], q[4])
    if math.abs(place[1] - q[2]) * 2 <= math.max(xs, qxs) * SQUARE
      and math.abs(place[3] - q[3]) * 2 <= math.max(zs, qzs) * SQUARE then return true end
  end
  return false
end

-- A row of places; with queued those that would cancel one of these buildings are left out.
local function fillRow(places, defID, facing, x, z, xstep, zstep, n, queued)
  for _ = 1, n do
    local place = snapped(defID, x, z, facing)
    if not (queued and cancelsQueued(queued, defID, place)) then places[#places + 1] = place end
    x, z = x + xstep, z + zstep
  end
end

-- The queued building at the point, or nil (CGameHelper::GetBuildCommand, of the selected units).
local function queuedAt(queued, x, z)
  for _, q in ipairs(queued) do
    local xs, zs = footprintOf(UnitDefs[q[1]], q[4])
    if math.abs(x - q[2]) < xs * SQUARE / 2 and math.abs(z - q[3]) < zs * SQUARE / 2 then return q end
  end
end

-- The seen unit as a building to build around: {def, x, z, facing}, or nil.
local function buildingOf(unit)
  local defID = unit and Spring.GetUnitDefID(unit)
  if not defID then return nil end
  local x, _, z = Spring.GetUnitPosition(unit)
  return { defID, x, z, Spring.GetUnitBuildFacing(unit) or 0 }
end

-- A ring of places around another building, each side's facing turned (GetBuildPositions).
local function around(places, defID, facing, other, queued)
  local xs, zs = footprintOf(UnitDefs[defID], facing)
  local oxs, ozs = footprintOf(UnitDefs[other[1]], other[4])
  local xsize, zsize, oxsize, ozsize = xs * SQUARE, zs * SQUARE, oxs * SQUARE, ozs * SQUARE
  local centre = snapped(other[1], other[2], other[3], other[4])
  local left, right = centre[1] - oxsize / 2, centre[1] + oxsize / 2
  local top, bottom = centre[3] - ozsize / 2, centre[3] + ozsize / 2
  local across, down = 1 + math.floor(oxsize / xsize), 1 + math.floor(ozsize / xsize)
  local function side(turn, x, z, xstep, zstep, n)
    fillRow(places, defID, (facing + turn) % 4, x, z, xstep, zstep, n, queued)
  end
  side(3, right + zsize / 2, top + xsize / 2, 0, xsize, down)
  side(2, right - xsize / 2, bottom + zsize / 2, -xsize, 0, across)
  side(1, left - zsize / 2, bottom - xsize / 2, 0, -xsize, down)
  side(0, left + xsize / 2, top - zsize / 2, xsize, 0, across)
end

-- The steps and counts of a drag from start to finish (CGuiHandler::GetBuildPositions).
local function stepsOf(def, facing, start, finish)
  local xs, zs = footprintOf(def, facing)
  local spacing = Spring.GetBuildSpacing()
  local xsize, zsize = SQUARE * (xs + spacing * 2), SQUARE * (zs + spacing * 2)
  local dx, dz = finish[1] - start[1], finish[3] - start[3]
  return {
    dx = dx, dz = dz,
    xnum = math.floor((math.abs(dx) + xsize * 1.4) / xsize),
    znum = math.floor((math.abs(dz) + zsize * 1.4) / zsize),
    xstep = dx > 0 and xsize or -xsize,
    zstep = dz > 0 and zsize or -zsize,
  }
end

local function hollow(places, defID, facing, start, s)
  local x, z, xstep, zstep, xnum, znum = start[1], start[3], s.xstep, s.zstep, s.xnum, s.znum
  if xnum > 1 and znum > 1 then
    fillRow(places, defID, facing, x, z + zstep, 0, zstep, znum - 1)
    fillRow(places, defID, facing, x + xstep, z + (znum - 1) * zstep, xstep, 0, xnum - 1)
    fillRow(places, defID, facing, x + (xnum - 1) * xstep, z + (znum - 2) * zstep, 0, -zstep, znum - 1)
    fillRow(places, defID, facing, x + (xnum - 2) * xstep, z, -xstep, 0, xnum - 1)
  elseif xnum == 1 then
    fillRow(places, defID, facing, x, z, 0, zstep, znum)
  elseif znum == 1 then
    fillRow(places, defID, facing, x, z, xstep, 0, xnum)
  end
end

local function filled(places, defID, facing, start, s)
  local z = start[3]
  for row = 0, s.znum - 1 do
    if row % 2 == 1 then
      fillRow(places, defID, facing, start[1] + (s.xnum - 1) * s.xstep, z, -s.xstep, 0, s.xnum)
    else
      fillRow(places, defID, facing, start[1], z, s.xstep, 0, s.xnum)
    end
    z = z + s.zstep
  end
end

local function line(places, defID, facing, start, s, straight)
  local xstep, zstep = s.xstep, s.zstep
  local alongX = math.abs(s.dx) > math.abs(s.dz)
  if alongX then
    zstep = straight and 0 or xstep * s.dz / (s.dx ~= 0 and s.dx or 1)
  else
    xstep = straight and 0 or zstep * s.dx / (s.dz ~= 0 and s.dz or 1)
  end
  fillRow(places, defID, facing, start[1], start[3], xstep, zstep, alongX and s.xnum or s.znum)
end

-- The places of a drag from (x1, z1) to (x2, z2), over unit if any, with the keys held, as
-- the GUI makes them.
local function placesOf(defID, x1, z1, x2, z2, unit)
  local def = UnitDefs[defID]
  local facing = Spring.GetBuildFacing()
  local alt, ctrl, _, shift = Spring.GetModKeyState()
  if Spring.GetInvertQueueKey() then shift = not shift end
  local finish = snapped(defID, x2, z2, facing)
  if not shift then return { finish }, facing end
  local places = {}
  local queued = ctrl and queuedBuildings()
  local other = ctrl and (buildingOf(unit) or queuedAt(queued, x2, z2))
  if other then
    around(places, defID, facing, other, queued)
    return places, facing
  end
  local start = snapped(defID, x1, z1, facing)
  local s = stepsOf(def, facing, start, finish)
  if alt and ctrl then hollow(places, defID, facing, start, s)
  elseif alt then filled(places, defID, facing, start, s)
  else line(places, defID, facing, start, s, ctrl) end
  return places, facing
end

-- The argument's numbers, from count to most of them (most is count when not given), or nil.
local function numbers(argument, count, most)
  local values = {}
  for word in argument:gmatch("%S+") do values[#values + 1] = tonumber(word) end
  if #values < count or #values > (most or count) then return nil end
  return values
end

local function dragOf(argument)
  local v = numbers(argument, 5, 6)
  if not v or not UnitDefs[v[1]] then return nil end
  return v
end

-- BAR's extractor snap (cmd_extractor_snap.lua's Update and MousePress): an extractor goes on the
-- nearest free resource spot, as BAR's resource spot builder finds and orders it
-- (WG.resource_spot_builder, admitted). The widget itself is not run: it draws its ghost with GL4
-- and takes the world's presses in MousePress, which are the page's here.
local function halfFootprint(defID, facing)
  local def = UnitDefs[defID]
  if facing % 2 == 1 then return 4 * def.zsize, 4 * def.xsize end
  return 4 * def.xsize, 4 * def.zsize
end

-- Whether the place overlaps a building the selected builders have queued (the snap then stands
-- aside, so that the click can cancel it as for any building).
local function clashesWithQueue(builder, defID, x, z)
  local w1, h1 = halfFootprint(defID, Spring.GetBuildFacing())
  local count, defs, xs, zs, facings = builder.GetSelectedBuildQueue()
  for i = 1, count do
    if facings[i] then
      local w2, h2 = halfFootprint(defs[i], facings[i])
      if math.abs(x - xs[i]) < w1 + w2 and math.abs(z - zs[i]) < h1 + h2 then return true end
    end
  end
  return false
end

-- The spots and the builders of an extractor (none for another building, or on a metal map).
local function extractorKind(defID)
  local builder, finder = WG.resource_spot_builder, WG.resource_spot_finder
  if not (builder and finder) then return nil end
  if builder.GetMexBuildings()[defID] and not finder.isMetalMap then
    return builder, finder.metalSpotsList, builder.GetMexConstructors()
  end
  if builder.GetGeoBuildings()[defID] then
    return builder, finder.geoSpotsList, builder.GetGeoConstructors()
  end
end

-- The snapped order for extractor defID with the pointer at (x, z), {def, x, y, z, facing, owner},
-- the resource spot builder's preview command, and the builders that can make it; nil when it
-- does not snap (not an extractor, no free spot, already at the spot or over a queued building).
local function extractorSnap(defID, x, z)
  local builder, spots, constructors = extractorKind(defID)
  if not builder then return nil end
  local _, _, _, shift = Spring.GetModKeyState()
  local cx, cy, cz = Spring.Pos2BuildPos(defID, x, Spring.GetGroundHeight(x, z), z)
  if clashesWithQueue(builder, defID, cx, cz) then return nil end
  local spot = builder.FindNearestValidSpotForExtractor(x, z, spots, defID, shift)
  if not spot then return nil end
  local cmd = builder.PreviewExtractorCommand({ x, cy, z }, defID, spot)
  if not cmd or #cmd == 0 then return nil end
  local dx, dy, dz = cmd[2] - cx, cmd[3] - cy, cmd[4] - cz
  if dx * dx + dy * dy + dz * dz < 1 then return nil end
  return cmd, constructors, { cx, cy, cz }
end

local function placement(argument)
  local v = dragOf(argument)
  if not v then return nil, "placement wants a building and two points" end
  local def = UnitDefs[v[1]]
  local answer = { def = v[1], xsize = def.xsize, zsize = def.zsize, builds = {} }
  local cmd, _, from = extractorSnap(v[1], v[4], v[5])
  if cmd then
    answer.facing, answer.snap = cmd[5], from
    answer.builds[1] = { cmd[2], cmd[3], cmd[4], cmd[5], Spring.TestBuildOrder(v[1], cmd[2], cmd[3], cmd[4], cmd[5]) }
    return answer
  end
  local places, facing = placesOf(unpack(v))
  answer.facing = facing
  for i, p in ipairs(places) do
    answer.builds[i] = { p[1], p[2], p[3], p[4], Spring.TestBuildOrder(v[1], p[1], p[2], p[3], p[4]) }
  end
  return answer
end

-- What BAR's grid menu does after the snap gave its order (cmd_extractor_snap's handleBuildMenu).
local function afterExtractor(shift)
  if not shift then Spring.SetActiveCommand(0) end
  local grid = WG.gridmenu
  if not (grid and grid.clearCategory and grid.getAlwaysReturn and grid.setCurrentCategory) then return end
  if not shift and not grid.getAlwaysReturn() then grid.clearCategory()
  elseif grid.getAlwaysReturn() then grid.setCurrentCategory(nil) end
end

-- Gives extractor <def> snapped for the pointer at (x, z) as BAR's snap does on a click: the
-- resource spot builder orders the selected builders that can make it (the others guard them).
local function extractor(argument)
  local v = numbers(argument, 3)
  if not v or not UnitDefs[v[1]] then return nil, "extractor wants a building and a point" end
  local cmd, constructors = extractorSnap(v[1], v[2], v[3])
  if not cmd then return { given = false } end
  local _, _, _, shift = Spring.GetModKeyState()
  if Spring.GetInvertQueueKey() then shift = not shift end
  WG.resource_spot_builder.ApplyPreviewCmds({ cmd }, constructors, shift)
  afterExtractor(shift)
  return { given = true, x = cmd[2], z = cmd[4] }
end

-- BAR's English order menu names, read once from the files of language/en: the game names a
-- command in its menu by the translation of its action (its area mex is called "Mex" in the
-- description and "Area Mex" in the menu). The key is commands.<action> in the pinned game and
-- ui.orderMenu.<action> in older ones. Spring.I18N is not in this widget's environment, so the
-- files are read as BAR's own i18n module reads them.
local orderMenuNames
local function orderMenu()
  if orderMenuNames then return orderMenuNames end
  orderMenuNames = {}
  for _, file in ipairs(VFS.DirList("language/en", "*.json")) do
    local ok, decoded = pcall(function() return Json.decode(VFS.LoadFile(file)) end)
    local tables = ok and decoded and { decoded.commands, decoded.ui and decoded.ui.orderMenu } or {}
    for _, names in pairs(tables) do
      if type(names) == "table" then
        for key, text in pairs(names) do orderMenuNames[key] = text end
      end
    end
  end
  return orderMenuNames
end

local function titleOf(desc)
  local title = desc.action and orderMenu()[desc.action]
  return type(title) == "string" and title or desc.name
end

-- The selection's command <id> as the GUI offers it: its type (the engine's CMDTYPE) and name.
local function command(argument)
  local id = tonumber(argument)
  local index = id and Spring.GetCmdDescIndex(id)
  local desc = index and Spring.GetActiveCmdDesc(index)
  if not desc then return nil, "no such command offered: " .. tostring(argument) end
  -- an area command's one parameter is the largest radius it may be given (the GUI's maxRadius)
  local radius = desc.params and #desc.params == 1 and tonumber(desc.params[1]) or nil
  return {
    id = id, type = desc.type, name = desc.name, action = desc.action, title = titleOf(desc),
    radius = radius,
  }
end

local function groundPoint(x, z)
  return { x, Spring.GetGroundHeight(x, z), z }
end

local FORMATION = {}

function FORMATION.start(f, v)
  local command, x, z = tonumber(v[1]), tonumber(v[2]), tonumber(v[3])
  if not (command and x and z) then return nil, "formation start wants a command and a point" end
  return { ok = f.StartFormation(groundPoint(x, z), command, false) }
end

function FORMATION.add(f, v)
  local added = 0
  for i = 1, #v - 1, 2 do
    local x, z = tonumber(v[i]), tonumber(v[i + 1])
    if x and z and f.AddFormationNode(groundPoint(x, z)) then added = added + 1 end
  end
  return { added = added }
end

FORMATION["end"] = function(f, v)
  local x, z = tonumber(v[1]), tonumber(v[2])
  local command = f.GetFormationCommand()
  return { ok = f.EndFormation(x and z and groundPoint(x, z) or nil, command) }
end

function FORMATION.cancel(f)
  return { ok = f.CancelFormation() }
end

local function formation(argument)
  local f = WG.customformations
  if not f then return nil, "no custom formations" end
  local words = {}
  for word in argument:gmatch("%S+") do words[#words + 1] = word end
  local step = FORMATION[table.remove(words, 1) or ""]
  if not step then return nil, "formation wants start, add, end or cancel" end
  return step(f, words)
end

local ORDER_REQUESTS = {
  placement = placement, formation = formation, extractor = extractor, command = command,
}
`;
