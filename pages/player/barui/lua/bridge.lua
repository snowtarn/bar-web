-- UI bridge in LuaUI: runs BAR's admitted 2D panels and publishes what they draw to the UI channel.
-- Install() runs before BAR's LuaUI/main.lua, Attach() after it.
-- The engine binds BarWebUI only once the game runs, so nothing is published before.

local Bridge = {}

local DIR = "LuaUI/barweb/"
local function include(file)
	return VFS.Include(DIR .. file, nil, VFS.RAW)
end

local Record = include("record.lua")
local Fonts = include("fonts.lua")
local Input = include("input.lua")
local Panels = include("panels.lua")
local Switches = include("switches.lua")
local Budget = include("budget.lua")
local Profile = include("profile.lua")
local Notes = include("notes.lua")
local Music = include("music.lua")
local Standins = include("standins.lua")
local admitted = include("admitted.lua")
local options = include("options.lua")

-- The headless loop calls DrawScreen in 8-15 ms bursts per 33 ms. A 1000 / 60 gap draws only
-- once a burst, about 31 a second. 5 ms gives about 60.
local MIN_DRAW_MS = 5

local budget = Budget.New(admitted)
local lastList = nil

-- Spring.GetTimer counts whole milliseconds.
local function now()
	return Spring.GetTimerMicros()
end

local function msSince(started)
	return Spring.DiffTimers(now(), started, true, true)
end

local function report(what, err)
	Spring.Echo("[bar-web UI] " .. what .. ": " .. tostring(err))
end

local profile = options.profile and Profile.New(now, msSince) or nil

local function timed(part, fn)
	return profile and Profile.Wrap(profile, "bridge:" .. part, fn) or fn
end

local function profileText()
	return profile and "\n" .. Profile.Text(profile, Profile.EngineValues()) or ""
end

-- First, since the text is cut at the channel's size and the page waits for answers.
local function answerText()
	local line = Input.AnswerLine()
	return line and line .. "\n" or ""
end

local handler = nil

local function typingText()
	local chat = handler and handler.WG and handler.WG.chat
	local ok, typing = pcall(function()
		return chat and chat.isInputActive and chat.isInputActive()
	end)
	return (ok and typing) and "K 1\n" or ""
end

local function viewedTeamText()
	local ok, team = pcall(Spring.GetMyTeamID)
	return (ok and type(team) == "number") and ("V " .. team .. "\n") or ""
end

-- WG.barweb* come from our pause widget, player/replay/luaui-pause.mjs.
local function pauseText()
	local pause = handler and handler.WG and handler.WG.barwebPause
	if type(pause) ~= "table" then
		return ""
	end
	return "Z " .. (pause.paused and "1" or "0") .. " " .. tostring(pause.by or "") .. "\n"
end

local function serverFrameText()
	local frame = handler and handler.WG and handler.WG.barwebServerFrame
	return type(frame) == "number" and ("G " .. math.floor(frame) .. "\n") or ""
end

local function gameOverText()
	return (handler and handler.WG and handler.WG.barwebGameOver) and "O\n" or ""
end

local publish = timed("publish", function(list, ms)
	if not BarWebUI then
		return
	end
	local stats = answerText() .. typingText() .. viewedTeamText() .. pauseText() .. serverFrameText() .. gameOverText() .. Music.Text() .. Budget.Text(budget, Record.Unsupported()) .. profileText()
	if list == lastList then
		BarWebUI.Publish(nil, ms, stats)
	elseif BarWebUI.Publish(list, ms, stats) then
		lastList = list
	end
end)

local function drawPanel(widget)
	local panel = Panels.FileOf(widget)
	local started = now()
	Record.BeginPanel(panel)
	local ok, err = pcall(widget.DrawScreen, widget)
	Record.EndPanel()
	if not ok then
		report(panel .. " DrawScreen", err)
	end
	return panel, msSince(started)
end

local drawTick = timed("drawTick", function(handler)
	local width, height = Input.view.width, Input.view.height
	handler:SetViewSize(width, height)
	Record.BeginFrame()
	local times = {}
	for _, widget in ipairs(Panels.Drawn(handler, admitted)) do
		local panel, ms = drawPanel(widget)
		times[panel] = ms
	end
	local list, bytes = Record.EndFrame(width, height)
	for panel, ms in pairs(times) do
		Budget.Add(budget, panel, ms, bytes[panel] or 0)
	end
	return list
end)

-- Draws at once when the page waits for an answer.
local function drawScreenOf(handler)
	local lastDraw
	local answered = 0
	local function due(started)
		local waiting = Input.answers.count ~= answered
		answered = Input.answers.count
		return waiting or not lastDraw or Spring.DiffTimers(started, lastDraw, true, true) >= MIN_DRAW_MS
	end
	return timed("DrawScreen", function()
		local started = now()
		if not due(started) then
			return
		end
		lastDraw = started
		local ok, list = pcall(drawTick, handler)
		if not ok then
			report("draw", list)
			return
		end
		publish(list, msSince(started))
	end)
end

function Bridge.Install()
	Platform.isHeadless = true -- BAR's handler then keeps every widget's draw call-ins off
	-- Without GL4 the settings window offers presets only up to medium. Ref: BAR gui_options.lua
	Platform.glHaveGL4 = true
	Platform.glHaveNVidia = true
	Notes.Capture(VFS)
	Music.Install(Spring)
	Panels.WatchInserts(Platform, options.passes or {}, admitted)
	Record.Install(gl)
	Fonts.Install(gl, Record)
	Input.InstallView(gl)
	Input.InstallClock()
	local missing = Record.Guard(gl, admitted)
	if #missing > 0 then
		report("the 2D subset lacks", table.concat(missing, " "))
	end
end

local function handOver(lines)
	local input = {}
	for _, line in ipairs(lines) do
		local list = line:match("^seen (%d+)$")
		if list then
			Record.Seen(tonumber(list))
		elseif not (Music.Handle(line) or (handler and Switches.Handle(handler, line))) then
			input[#input + 1] = line
		end
	end
	Input.HandleAll(input)
end

local takeInput = timed("input", function()
	if BarWebUI then
		handOver(BarWebUI.TakeInput())
	end
end)

-- Keeps key text and pointer lines in the order the page sent them.
local function takeInputBefore(method)
	return function(self, ...)
		takeInput()
		return method(self, ...)
	end
end

-- Page diagnostics and the soundless engine's sound load warnings stay out of BAR's chat panel.
-- See player/replay/engine-log-filter.mjs.
local PAGE_LINES = {
	"^%[RenderInterface%]",
	"^%[bar%-web",
	"^%[net%-player%]",
	'^%[LoadSoundFile%] could not load sound ".-" from {Unit,Weapon}Def',
}

-- Skips the engine's frame stamp "[f=0000786] " and level "Warning: ".
local function pageLine(message)
	if type(message) ~= "string" then
		return false
	end
	local text = message:match("^%[f=%d+%] (.*)$") or message
	text = text:match("^%a+: (%[.*)$") or text
	for _, pattern in ipairs(PAGE_LINES) do
		if text:find(pattern) then
			return true
		end
	end
	return false
end

local function withoutPageLines(method)
	return function(self, message, ...)
		if not pageLine(message) then
			return method(self, message, ...)
		end
	end
end

local function takeInputFirst(update, saveSettings, standIns)
	return function(...)
		takeInput()
		saveSettings()
		standIns(handler.WG)
		if update then
			return update(...)
		end
	end
end

function Bridge.Attach()
	handler = Update and Panels.HandlerOf(Update)
	if not handler then
		report("attach", "BAR's widget handler was not found: no panel is drawn")
		return
	end
	Panels.Guard(handler, admitted, Record)
	if profile then
		Profile.WrapHandler(profile, handler)
	end
	Input.RefreshHover = function()
		Input.WithFreshClock(function()
			handler:Update()
		end)
	end
	Panels.LeaveMouseToPage(handler, options.pageMouse or {})
	Panels.KeepDrawScreen(handler, drawScreenOf(handler))
	local saveSettings = Panels.SaveSettings(handler, os.clock)
	Update = takeInputFirst(Update, saveSettings, Standins.For(admitted))
	Panels.WrapCallIn(handler, "KeyPress", takeInputBefore)
	Panels.WrapCallIn(handler, "KeyRelease", takeInputBefore)
	Panels.WrapCallIn(handler, "AddConsoleLine", withoutPageLines)
	local noted, failure = pcall(Notes.Apply, options.notes or {}, handler.WG)
	if not noted then
		report("notes", failure)
	end
end

Bridge.HandleInput = Input.Handle

return Bridge
