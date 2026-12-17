// The reclaim fields part of our LuaUI data source (luaui-data-source.mjs): the wrecks' metal and
// energy gathered into fields, as BAR's Reclaim Field Highlight shows them (gui_reclaim_field_highlight.lua),
// from the engine's public API only (Spring.GetAllFeatures, GetFeatureResources,
// GetFeaturePosition): features of a metal (or energy) value, those within EPSILON of each other
// joined (BAR's epsilon, 300), each field with its total, its centre and the outline of its
// features, padded. The page draws them (features/reclaim-fields.mjs). Request "reclaim" answers
// {frame, metal: [field], energy: [field]}; a field is {value, count, x, y, z, hull: [[x, z]]},
// the largest ones first, at most MAX_FIELDS of each.

export const RECLAIM_LUA = `
-- BAR's constants: the clustering distance and the smallest metal worth a field.
local EPSILON = 300
local MIN_METAL = 9
local MIN_ENERGY = 50
local PADDING = 60 -- elmos round the outermost features
local MAX_FIELDS = 120
local HULL_SIDES = 8

-- The features that are worth a field: {metal = wrecks with metal, energy = wrecks with energy} (a
-- feature is in both lists when it holds both).
local function wrecks()
  local metal, energy = {}, {}
  for _, id in ipairs(Spring.GetAllFeatures()) do
    local m, _, e = Spring.GetFeatureResources(id)
    if (m and m >= MIN_METAL) or (e and e >= MIN_ENERGY) then
      local x, _, z = Spring.GetFeaturePosition(id)
      if x and m and m >= MIN_METAL then metal[#metal + 1] = { x = x, z = z, value = m } end
      if x and e and e >= MIN_ENERGY then energy[#energy + 1] = { x = x, z = z, value = e } end
    end
  end
  return metal, energy
end

-- Union-find over the wrecks, joined when closer than EPSILON (a grid of EPSILON cells keeps the
-- search to the neighbouring cells).
local function root(parent, i)
  while parent[i] ~= i do
    parent[i] = parent[parent[i]]
    i = parent[i]
  end
  return i
end

local function cellOf(wreck)
  return math.floor(wreck.x / EPSILON), math.floor(wreck.z / EPSILON)
end

local function gridOf(list)
  local grid = {}
  for i, wreck in ipairs(list) do
    local cx, cz = cellOf(wreck)
    local key = cx .. ":" .. cz
    grid[key] = grid[key] or {}
    grid[key][#grid[key] + 1] = i
  end
  return grid
end

local function joinNeighbours(list, grid, parent, i)
  local wreck = list[i]
  local cx, cz = cellOf(wreck)
  for dx = -1, 1 do
    for dz = -1, 1 do
      for _, j in ipairs(grid[(cx + dx) .. ":" .. (cz + dz)] or {}) do
        local other = list[j]
        local ddx, ddz = wreck.x - other.x, wreck.z - other.z
        if j > i and ddx * ddx + ddz * ddz < EPSILON * EPSILON then
          parent[root(parent, j)] = root(parent, i)
        end
      end
    end
  end
end

local function groups(list)
  local parent, grid = {}, gridOf(list)
  for i = 1, #list do parent[i] = i end
  for i = 1, #list do joinNeighbours(list, grid, parent, i) end
  local byRoot, out = {}, {}
  for i, wreck in ipairs(list) do
    local r = root(parent, i)
    if not byRoot[r] then
      byRoot[r] = {}
      out[#out + 1] = byRoot[r]
    end
    byRoot[r][#byRoot[r] + 1] = wreck
  end
  return out
end

-- The convex hull (Andrew's monotone chain) of points {x, z}, counter-clockwise.
local function cross(o, a, b)
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)
end

local function hullOf(points)
  if #points < 2 then return points end
  table.sort(points, function(a, b) return a.x < b.x or (a.x == b.x and a.z < b.z) end)
  local hull = {}
  for _, p in ipairs(points) do
    while #hull >= 2 and cross(hull[#hull - 1], hull[#hull], p) <= 0 do hull[#hull] = nil end
    hull[#hull + 1] = p
  end
  local lower = #hull + 1
  for i = #points - 1, 1, -1 do
    local p = points[i]
    while #hull >= lower and cross(hull[#hull - 1], hull[#hull], p) <= 0 do hull[#hull] = nil end
    hull[#hull + 1] = p
  end
  hull[#hull] = nil
  return hull
end

-- Each wreck stands for a circle of PADDING round it (HULL_SIDES points): the hull of those is the
-- field's outline, so one wreck makes an octagon. Only the hull of the wrecks' places can be on
-- it, so the circles go on those alone.
local function paddedPoints(members)
  local points = {}
  for _, wreck in ipairs(hullOf(members)) do
    for k = 0, HULL_SIDES - 1 do
      local angle = 2 * math.pi * k / HULL_SIDES
      points[#points + 1] = { x = wreck.x + PADDING * math.cos(angle), z = wreck.z + PADDING * math.sin(angle) }
    end
  end
  return hullOf(points)
end

local function rounded(v)
  return math.floor(v + 0.5)
end

local function fieldOf(members)
  local value, sx, sz = 0, 0, 0
  for _, wreck in ipairs(members) do
    value, sx, sz = value + wreck.value, sx + wreck.x * wreck.value, sz + wreck.z * wreck.value
  end
  local x, z = sx / value, sz / value
  local hull = {}
  for i, p in ipairs(paddedPoints(members)) do hull[i] = { rounded(p.x), rounded(p.z) } end
  return { value = rounded(value), count = #members, x = rounded(x), y = rounded(Spring.GetGroundHeight(x, z)),
    z = rounded(z), hull = hull }
end

local function fieldsOf(list)
  local fields = {}
  for _, members in ipairs(groups(list)) do fields[#fields + 1] = fieldOf(members) end
  table.sort(fields, function(a, b) return a.value > b.value end)
  for i = #fields, MAX_FIELDS + 1, -1 do fields[i] = nil end
  return fields
end

local function reclaim()
  local metal, energy = wrecks()
  return { frame = Spring.GetGameFrame(), metal = fieldsOf(metal), energy = fieldsOf(energy) }
end

local RECLAIM_REQUESTS = { reclaim = reclaim }
`;
