// Our LuaUI widget for the engine as a player in a game on another server (the spectate entry's
// play=1, network-client.mjs): BAR's lobby game waits in the pre-game until every player is ready.
//
// Ready (autoReady, the default): as BAR's pre-game widget (gui_pregameui.lua) does when its
// auto-ready countdown ends, GameSetup says the player is ready; the engine then sends the forced ready state, and BAR's
// spawn gadget (game_initial_spawn.lua) puts the commander where it guesses best in the team's
// box. Should GameSetup not be called (a run that draws nothing), the widget asks for the centre
// of the team's start box with the ready flag after READY_FALLBACK_S seconds instead. A client of
// another server cannot use `forcestart`: the game server takes it only from its host. Without
// autoReady the page's player places the start and readies (the skirmish's start placing, through
// the data source, which learns from WG.webNetPlayer that a ready without a placed start must name
// a spot, as `forcestart` is not ours to send).
//
// Arriving: as BAR's pre-game panel (gui_pregameui_draft.lua) does, which a page that draws BAR's
// interface itself never loads, the player says it has joined (joined_game, to the spawn gadget
// game_initial_spawn.lua) and, in a draft (the modoption draft_mode, BAR's server's default
// "random"), that it has joined the draft (i_have_joined_fair): the draft of an ally team starts
// only when each of its players has said so, and until then the gadget refuses every start placed.
//
// Order round trip (probes, the default): from game frame PROBE_FIRST, every PROBE_EVERY frames, PROBES times, it moves
// its first unit a little (Spring.GiveOrderToUnit: the order goes to the game server and back)
// and measures the wall time until the simulation executes that order (UnitCommand). Each
// result is a log line "[net-player] order N ms F frames"; Shutdown logs them all again in one
// line, near the end of the page's log tail.

export const NET_PLAYER_FILE = "web_net_player.lua";

export const NET_PLAYER_PATH = `LuaUI/Widgets/${NET_PLAYER_FILE}`;

// startpostype 2 in the engine's start script: choose in game.
const CHOOSE_IN_GAME = 2;

const READY_FALLBACK_S = 10;
const PROBE_FIRST = 300;
const PROBE_EVERY = 300;
const PROBES = 8;
const PROBE_STEP = 48;

// The widget's text; `autoReady` and `probes` as above.
export const netPlayerWidget = ({
  autoReady = true,
  probes = true,
} = {}) => `function widget:GetInfo()
  return {
    name = "Web net player",
    desc = "Joins, readies a player of a game on another server and measures the orders' round trip",
    author = "bar-web",
    license = "GNU GPL, v2 or later",
    layer = 1000000,
    enabled = true,
  }
end

local CHOOSE_IN_GAME = ${CHOOSE_IN_GAME}
local AUTO_READY = ${autoReady}
local READY_FALLBACK_S = ${READY_FALLBACK_S}
local PROBE_FIRST = ${PROBE_FIRST}
local PROBE_EVERY = ${PROBE_EVERY}
local PROBES = ${probes ? PROBES : 0}
local PROBE_STEP = ${PROBE_STEP}

local started = Spring.GetTimer()
local DRAFT_MODE = Spring.GetModOptions().draft_mode
local DRAFTING = DRAFT_MODE ~= nil and DRAFT_MODE ~= "disabled" -- as game_initial_spawn.lua reads it
local arrived = false
local readied = false
local probes = 0
local pending = nil
local results = {}

local function placing()
  return Game.startPosType == CHOOSE_IN_GAME and Spring.GetGameFrame() == 0
    and not Spring.GetSpectatingState()
end

function widget:Initialize()
  WG.webNetPlayer = true
end

function widget:GameSetup(state, ready, playerStates)
  if not AUTO_READY or not placing() then return false, false end
  if not readied then Spring.Echo("[net-player] ready (GameSetup)") end
  readied = true
  return true, true
end

-- The centre of this player's start box, with the ready flag.
local function readyInBox()
  local xmin, zmin, xmax, zmax = Spring.GetAllyTeamStartBox(Spring.GetMyAllyTeamID())
  if not xmin then return end
  local x, z = (xmin + xmax) / 2, (zmin + zmax) / 2
  Spring.RequestStartPosition(x, Spring.GetGroundHeight(x, z), z, true)
  Spring.Echo(string.format("[net-player] ready at the box centre %d %d", x, z))
  readied = true
end

-- Says once that this player has joined the pre-game, and the draft when there is one.
local function arrive()
  arrived = true
  Spring.SendLuaRulesMsg("joined_game")
  if DRAFTING then Spring.SendLuaRulesMsg("i_have_joined_fair") end
  Spring.Echo("[net-player] joined" .. (DRAFTING and (" the " .. DRAFT_MODE .. " draft") or ""))
end

function widget:Update()
  if not arrived and placing() then arrive() end
  if not AUTO_READY or readied or not placing() then return end
  if Spring.DiffTimers(Spring.GetTimer(), started) > READY_FALLBACK_S then readyInBox() end
end

function widget:GameStart()
  Spring.Echo(string.format("[net-player] game start after %.1f s", Spring.DiffTimers(Spring.GetTimer(), started)))
end

local function probe(frame)
  local unit = Spring.GetTeamUnits(Spring.GetMyTeamID())[1]
  if not unit then return end
  local x, y, z = Spring.GetUnitPosition(unit)
  local dx = (probes % 2 == 0) and PROBE_STEP or -PROBE_STEP
  probes = probes + 1
  pending = { n = probes, unit = unit, frame = frame, timer = Spring.GetTimer() }
  Spring.GiveOrderToUnit(unit, CMD.MOVE, { x + dx, y, z }, 0)
end

function widget:GameFrame(frame)
  if Spring.GetSpectatingState() or probes >= PROBES or frame < PROBE_FIRST then return end
  if (frame - PROBE_FIRST) % PROBE_EVERY == 0 then probe(frame) end
end

function widget:UnitCommand(unitID, unitDefID, unitTeam, cmdID)
  if not pending or unitID ~= pending.unit or cmdID ~= CMD.MOVE then return end
  local ms = Spring.DiffTimers(Spring.GetTimer(), pending.timer) * 1000
  local frames = Spring.GetGameFrame() - pending.frame
  results[#results + 1] = string.format("%.0f/%d", ms, frames)
  Spring.Echo(string.format("[net-player] order %d %.1f ms %d frames", pending.n, ms, frames))
  pending = nil
end

function widget:Shutdown()
  WG.webNetPlayer = nil
  if PROBES == 0 then return end
  Spring.Echo("[net-player] orders ms/frames: " .. table.concat(results, " "))
end
`;
