-- Sync logger: a LuaUI widget that writes each simulated frame's sync checksum, so that a run of
-- the wasm engine can be checked frame by frame against the checksums in the replay (and
-- against another run). It measures only; it changes no simulation state.
--
-- Who loads it: the replay tool's wasm recording runs (tools/replay/src/record/run-engine.ts
-- copies it into the write directory's LuaUI/Widgets) and the replay page's engine (packaged
-- by scripts/package-engine.sh as the engine package's widget; pages/player/replay/engine-fs.mjs
-- writes it into the engine's file system, run by luaui-stub.mjs's handler), and
-- scripts/browser-replay.sh. The native recording build writes the checksums itself
-- (engine/recorder/), so the job's recordings run without it.
--
-- BAR sandboxes user widgets: they may only write below LuaUI/Config and LuaUI/Widgets. Reads
-- LuaUI/Config/replay_config.lua; writes into LuaUI/Config of the write directory:
--   checksums.txt  one line per simulated frame: "<frame> <checksum>"
--   timing.csv     "frame,sim_ms" per frame (sim time of the frame before it)
--   stats.csv      every statsInterval frames: frame, units, lua heap (KiB), wall seconds
--   profile.csv    every statsInterval frames: frame, then the engine profiler's running total (ms)
--                  of each timer in PROFILE_TIMERS (main thread against thread pool)
-- Optionally sets the playback speed and sends commands at given frames (config.commands:
-- { {frame = F, cmd = "..."}, ... }; frame -1 means at start, before the speed is set), e.g.
-- "setmaxspeed 1000", "save name -y", "luaui disable".
-- With config.dump = {from = F1, to = F2[, kinds = "URFPTW"]} it also writes state.txt: for each
-- frame in [F1, F2] every unit (U) and its resource use (R), feature (F) and projectile (P), each team's resources (T) and
-- the wind (W), and on request the game rules parameters (G), one line each; kinds picks which (to find the first object that differs
-- between two engine builds).

local widget = widget ---@type Widget

function widget:GetInfo()
	return {
		name = "Sync Logger",
		desc = "Logs each frame's sync checksum, sim time and unit counts",
		layer = -math.huge,
		enabled = true,
	}
end

local DIR = "LuaUI/Config/"
local DEFAULT_CONFIG = { speed = 0, statsInterval = 300, commands = {}, dump = nil }

local function loadConfig()
	local config = {}
	for k, v in pairs(DEFAULT_CONFIG) do
		config[k] = v
	end
	local file = io.open(DIR .. "replay_config.lua", "r")
	local chunk = file and loadstring(file:read("*a"))
	if file then
		file:close()
	end
	local ok, overrides = false, nil
	if chunk then
		ok, overrides = pcall(chunk)
	end
	for k, v in pairs(ok and overrides or {}) do
		config[k] = v
	end
	return config
end

-- Profiler timers whose running totals go into profile.csv. The "ThreadPool::" ones are
-- multi-threaded timers: they add up the time of every thread of the pool.
local PROFILE_TIMERS = {
	"Sim",
	"Sim::GameFrame",
	"Sim::Unit::MoveType",
	"Sim::Unit::Update",
	"Sim::Unit::Weapon",
	"Sim::Projectiles",
	"Sim::Path",
	"Sim::Los",
	"Sim::Script",
	"ThreadPool::RunTask",
	"ThreadPool::WaitFor",
	"ThreadPool::AddTask",
}

local config = loadConfig()
local checksumFile, timingFile, statsFile, profileFile, stateFile
local lastSimTotal = 0
local startTimer

local function openFile(name, header)
	local f, err = io.open(DIR .. name, "w")
	if not f then
		Spring.Echo("[SyncLogger] cannot open " .. name .. ": " .. tostring(err))
	end
	if f then
		f:setvbuf("full")
		if header then
			f:write(header, "\n")
		end
	end
	return f
end

local function sendCommandsAt(frame)
	for _, entry in ipairs(config.commands) do
		if entry.frame == frame then
			Spring.Echo("[SyncLogger] command at frame " .. frame .. ": " .. entry.cmd)
			Spring.SendCommands(entry.cmd)
		end
	end
end

local function simTotalMs()
	return (Spring.GetProfilerTimeRecord("Sim")) or 0
end

function widget:Initialize()
	checksumFile = openFile("checksums.txt")
	timingFile = openFile("timing.csv", "frame,sim_ms")
	statsFile = openFile("stats.csv", "frame,units,lua_heap_kib,wall_s")
	profileFile = openFile("profile.csv", "frame," .. table.concat(PROFILE_TIMERS, ","))
	startTimer = Spring.GetTimer()
	sendCommandsAt(-1)
	if config.speed > 0 then
		Spring.SendCommands("setspeed " .. config.speed, "speedcontrol 0")
	end
	Spring.Echo("[SyncLogger] sync logger initialized, speed=" .. tostring(config.speed))
end

local function logProfile(frame)
	if frame == 900 then
		Spring.Echo("[SyncLogger] profiler records: " .. table.concat(Spring.GetProfilerRecordNames(), " "))
	end
	local totals = {}
	for i, name in ipairs(PROFILE_TIMERS) do
		totals[i] = string.format("%.3f", (Spring.GetProfilerTimeRecord(name)) or 0)
	end
	profileFile:write(frame, ",", table.concat(totals, ","), "\n")
end

local function logStats(frame)
	logProfile(frame)
	local units = #Spring.GetAllUnits()
	local wall = Spring.DiffTimers(Spring.GetTimer(), startTimer)
	statsFile:write(string.format("%d,%d,%d,%.2f\n", frame, units, collectgarbage("count"), wall))
end

local function flushAll()
	for _, f in ipairs({ checksumFile, timingFile, statsFile, profileFile }) do
		f:flush()
	end
end

local function fmt(...)
	local parts = {}
	for i = 1, select("#", ...) do
		local v = select(i, ...)
		parts[i] = type(v) == "number" and string.format("%.9g", v) or tostring(v)
	end
	return table.concat(parts, " ")
end

local function dumpUnits(frame)
	for _, id in ipairs(Spring.GetAllUnits()) do
		local x, y, z = Spring.GetUnitPosition(id)
		local vx, vy, vz = Spring.GetUnitVelocity(id)
		local dx, dy, dz = Spring.GetUnitDirection(id)
		local health, maxHealth, paralyze, capture, build = Spring.GetUnitHealth(id)
		local cmd = Spring.GetUnitCurrentCommand(id)
		local def = UnitDefs[Spring.GetUnitDefID(id)]
		stateFile:write(frame, " U ", fmt(id, def and def.name, Spring.GetUnitTeam(id), x, y, z,
			vx, vy, vz, dx, dy, dz, health, maxHealth, paralyze, capture, build,
			Spring.GetUnitExperience(id), cmd), "\n")
	end
end

local function dumpFeatures(frame)
	for _, id in ipairs(Spring.GetAllFeatures()) do
		local x, y, z = Spring.GetFeaturePosition(id)
		local health = Spring.GetFeatureHealth(id)
		local metal, _, energy = Spring.GetFeatureResources(id)
		local def = FeatureDefs[Spring.GetFeatureDefID(id)]
		stateFile:write(frame, " F ", fmt(id, def and def.name, x, y, z, health, metal, energy), "\n")
	end
end

local function dumpProjectiles(frame)
	local list = Spring.GetProjectilesInRectangle(-1e6, -1e6, 1e6, 1e6, false, false) or {}
	for _, id in ipairs(list) do
		local x, y, z = Spring.GetProjectilePosition(id)
		local vx, vy, vz = Spring.GetProjectileVelocity(id)
		stateFile:write(frame, " P ", fmt(id, Spring.GetProjectileOwnerID(id), x, y, z, vx, vy, vz), "\n")
	end
end

local function dumpTeams(frame)
	for _, team in ipairs(Spring.GetTeamList()) do
		stateFile:write(frame, " T ", fmt(team, "metal", Spring.GetTeamResources(team, "metal")), "\n")
		stateFile:write(frame, " T ", fmt(team, "energy", Spring.GetTeamResources(team, "energy")), "\n")
	end
end

local function dumpUnitResources(frame)
	for _, id in ipairs(Spring.GetAllUnits()) do
		stateFile:write(frame, " R ", fmt(id, Spring.GetUnitResources(id)), "\n")
	end
end

local function dumpGameRules(frame)
	local params = Spring.GetGameRulesParams() or {}
	local names = {}
	for name in pairs(params) do
		names[#names + 1] = name
	end
	table.sort(names)
	for _, name in ipairs(names) do
		stateFile:write(frame, " G ", fmt(name, params[name]), "\n")
	end
end

local function dumpWind(frame)
	stateFile:write(frame, " W ", fmt(Spring.GetWind()), "\n")
end

-- One letter per kind of line: Units, unit Resources, Features, Projectiles, Teams, Wind,
-- Game rules parameters (G) and damage events (D, see widget:UnitDamaged) only when asked for.
local DUMPERS = {
	U = dumpUnits,
	R = dumpUnitResources,
	F = dumpFeatures,
	P = dumpProjectiles,
	T = dumpTeams,
	W = dumpWind,
	G = dumpGameRules,
}

local function dumpState(frame)
	local range = config.dump
	if not range or frame < range.from or frame > range.to then
		return
	end
	stateFile = stateFile or openFile("state.txt")
	for kind in (range.kinds or "URFPTW"):gmatch(".") do
		local dump = DUMPERS[kind] -- nil for D: damage is logged by widget:UnitDamaged
		if dump then
			dump(frame)
		end
	end
	if frame % config.statsInterval == 0 or frame == range.to then
		stateFile:flush()
	end
end

function widget:GameFrame(frame)
	if frame == 0 then
		return
	end
	local total = simTotalMs()
	checksumFile:write(frame - 1, " ", Spring.GetPrevFrameSyncChecksum(), "\n")
	timingFile:write(frame - 1, ",", string.format("%.4f", total - lastSimTotal), "\n")
	lastSimTotal = total
	if frame % config.statsInterval == 0 then
		logStats(frame)
		flushAll()
	end
	sendCommandsAt(frame)
	dumpState(frame)
end

-- Damage events (kind D): written as they happen, so they carry the current game frame.
function widget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID)
	local range, frame = config.dump, Spring.GetGameFrame()
	if not range or not (range.kinds or ""):find("D", 1, true) or frame < range.from or frame > range.to then
		return
	end
	stateFile = stateFile or openFile("state.txt")
	local health = Spring.GetUnitHealth(unitID)
	stateFile:write(frame, " D ", fmt(unitID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID, health), "\n")
end

function widget:GameOver()
	logStats(Spring.GetGameFrame())
	flushAll()
end

function widget:Shutdown()
	for _, f in ipairs({ checksumFile, timingFile, statsFile, profileFile, stateFile }) do
		f:close()
	end
end
