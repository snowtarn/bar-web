-- Quit After: leaves the game cleanly ("quitforce": the client tells the server it quits) once
-- the engine has run for a given number of wall seconds, for spectator sessions whose length is
-- set in time, not in game frames. Reads LuaUI/Config/quit_after.lua: return { seconds = N }.
-- Sends nothing else.

local widget = widget ---@type Widget

function widget:GetInfo()
	return {
		name = "Quit After",
		desc = "Quits after a set number of wall seconds",
		layer = -math.huge,
		enabled = true,
	}
end

local seconds
local start
local quitting = false

function widget:Initialize()
	local file = io.open("LuaUI/Config/quit_after.lua", "r")
	local chunk = file and loadstring(file:read("*a"))
	if file then
		file:close()
	end
	local ok, config = false, nil
	if chunk then
		ok, config = pcall(chunk)
	end
	seconds = ok and config and config.seconds or nil
	start = Spring.GetTimer()
	Spring.Echo("[QuitAfter] seconds=" .. tostring(seconds))
end

function widget:Update()
	if quitting or not seconds then
		return
	end
	if Spring.DiffTimers(Spring.GetTimer(), start) >= seconds then
		quitting = true
		Spring.Echo("[QuitAfter] quitting")
		Spring.SendCommands("quitforce")
	end
end
