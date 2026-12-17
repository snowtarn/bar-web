-- LuaUI profiler for uiprofile=1: time and allocation per widget call-in and bridge part.
-- The engine collects garbage only between call-ins (engine: CLuaHandle::CollectGarbage), so a
-- call's count growth is what it allocated. Totals run from the start, readers diff two samples.
--   C <widget file>:<call-in> <calls> <ms> <KB>   largest times, as many as fit
--   E <timer> <value>                             frame, ENGINE_TIMERS in ms, luaKB

local Profile = {}

local floor = math.floor
local concat = table.concat

local TEXT_BYTES = 2400 -- of the statistics' 4096, the rest is budgets and refused calls
-- Special timers, always running. Running totals in ms.
local ENGINE_TIMERS = { "Sim", "Draw", "Lua::Callins::Unsynced", "Lua::CollectGarbage::Unsynced" }

local function round(x)
	return floor(x * 1000 + 0.5) / 1000
end

-- elapsed(since) -> ms, memory() -> KB.
function Profile.New(clock, elapsed, memory)
	memory = memory or function()
		return collectgarbage("count")
	end
	return { clock = clock, elapsed = elapsed, memory = memory, entries = {} }
end

local function entryOf(profile, key)
	local entry = profile.entries[key]
	if not entry then
		entry = { calls = 0, ms = 0, kb = 0 }
		profile.entries[key] = entry
	end
	return entry
end

function Profile.Wrap(profile, key, fn)
	local entry = entryOf(profile, key)
	local clock, elapsed, memory = profile.clock, profile.elapsed, profile.memory
	local function finish(started, kb, ...)
		entry.calls = entry.calls + 1
		entry.ms = entry.ms + elapsed(started)
		entry.kb = entry.kb + math.max(0, memory() - kb)
		return ...
	end
	return function(...)
		local kb = memory()
		return finish(clock(), kb, fn(...))
	end
end

-- BAR's handler keeps a `<name>List` per call-in.
function Profile.CallInsOf(handler)
	local names = {}
	for key, value in pairs(handler) do
		local name = type(key) == "string" and type(value) == "table" and key:match("^(%u%w*)List$")
		if name then
			names[#names + 1] = name
		end
	end
	table.sort(names)
	return names
end

function Profile.WrapWidget(profile, widget, names)
	if widget.__barWebProfiled then
		return
	end
	local file = widget.whInfo and widget.whInfo.basename or "?"
	for _, name in ipairs(names) do
		local fn = rawget(widget, name)
		if type(fn) == "function" then
			widget[name] = Profile.Wrap(profile, file .. ":" .. name, fn)
		end
	end
	widget.__barWebProfiled = true
end

function Profile.WrapHandler(profile, handler)
	local names = Profile.CallInsOf(handler)
	for _, widget in ipairs(handler.widgets or {}) do
		Profile.WrapWidget(profile, widget, names)
	end
	local insert = handler.InsertWidgetRaw
	handler.InsertWidgetRaw = function(self, widget, ...)
		if widget then
			Profile.WrapWidget(profile, widget, names)
		end
		return insert(self, widget, ...)
	end
end

local function largestFirst(entries)
	local keys = {}
	for key, entry in pairs(entries) do
		if entry.calls > 0 then
			keys[#keys + 1] = key
		end
	end
	table.sort(keys, function(a, b)
		return entries[a].ms > entries[b].ms
	end)
	return keys
end

function Profile.EngineValues()
	local values = { { "frame", Spring.GetGameFrame() } }
	for _, name in ipairs(ENGINE_TIMERS) do
		values[#values + 1] = { name, round((Spring.GetProfilerTimeRecord(name)) or 0) }
	end
	values[#values + 1] = { "luaKB", floor(collectgarbage("count")) }
	return values
end

function Profile.Text(profile, engineValues)
	local lines, bytes = {}, 0
	for _, value in ipairs(engineValues) do
		lines[#lines + 1] = "E " .. value[1] .. " " .. value[2]
		bytes = bytes + #lines[#lines] + 1
	end
	for _, key in ipairs(largestFirst(profile.entries)) do
		local entry = profile.entries[key]
		local line = concat({ "C", key, entry.calls, round(entry.ms), floor(entry.kb + 0.5) }, " ")
		if bytes + #line + 1 > TEXT_BYTES then
			break
		end
		lines[#lines + 1] = line
		bytes = bytes + #line + 1
	end
	return concat(lines, "\n")
end

return Profile
