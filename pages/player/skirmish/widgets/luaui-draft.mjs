// The start draft part of our LuaUI data source (luaui-data-source.mjs). BAR's server games draft
// the start order (the modoption draft_mode: random, skill, captain or fair): each player's
// interface hears from BAR's draft gadget (game_draft_spawn_order.lua) when its ally team has
// joined ("DraftOrderAllyTeamJoined <allyTeam>"), the team's order ("DraftOrderPlayersOrder
// <allyTeam> <playerID>...") and whose turn it is ("DraftOrderPlayerTurn <allyTeam> <index>").
// The gadget refuses a start until the team has joined, and in an ordered draft until the
// player's turn has come (isTurnToPlace: the player's index at most the turn's, or no order).
// startboxes' answer carries it as `draft`: {canPlace, turn} (`turn`: the name of the player
// whose turn it is, when that is not this one), or nothing without a draft.

export const DRAFT_LUA = `
local ORDERED = { random = true, skill = true, captain = true } -- the modes that take turns
local draft = { joined = false, order = nil, turn = 0 }

local function words(msg)
  local list = {}
  for word in msg:gmatch("%S+") do list[#list + 1] = word end
  return list
end

-- Keeps what the draft gadget says about this player's ally team.
local function hearDraft(msg)
  local w = words(msg)
  if tonumber(w[2]) ~= Spring.GetMyAllyTeamID() then return end
  if w[1] == "DraftOrderAllyTeamJoined" then
    draft.joined = true
  elseif w[1] == "DraftOrderPlayersOrder" then
    draft.order = {}
    for i = 3, #w do draft.order[#draft.order + 1] = tonumber(w[i]) end
  elseif w[1] == "DraftOrderPlayerTurn" then
    draft.turn = tonumber(w[3]) or 0
  end
end

-- This player's place in the order, or nil.
local function myPlace()
  for i, id in ipairs(draft.order or {}) do
    if id == Spring.GetMyPlayerID() then return i end
  end
end

-- The draft as the page needs it, or nil without one (as game_initial_spawn.lua reads the mode).
local function draftState()
  local mode = Spring.GetModOptions().draft_mode
  if mode == nil or mode == "disabled" then return nil end
  if not draft.joined then return { canPlace = false } end
  local mine = myPlace()
  if not ORDERED[mode] or not mine or draft.turn <= 0 or mine <= draft.turn then
    return { canPlace = true }
  end
  local current = draft.order[draft.turn]
  return { canPlace = false, turn = current and Spring.GetPlayerInfo(current, false) or nil }
end

function widget:RecvLuaMsg(msg)
  if msg:sub(1, 10) == "DraftOrder" then hearDraft(msg) end
end
`;
