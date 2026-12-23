local h = dofile("tests/unit/barui-lua/harness.lua")
local dir = arg[1] or "pages/player/barui/lua/"

-- The engine's globals as far as the bridge uses them.
local ADMITTED = {
	["gui_panel.lua"] = { ms = 5, bytes = 100000 },
	["gui_groups.lua"] = { ms = 5, bytes = 100000 },
}
VFS = {
	RAW = "raw",
	Include = function(path)
		local file = path:match("[^/]+$")
		if file == "admitted.lua" then
			return ADMITTED
		end
		if file == "options.lua" then
			return { profile = false }
		end
		return dofile(dir .. file)
	end,
}
local clock = 0 -- ms
local frame = 0
local echoed = {}
Spring = {
	Echo = function(text)
		echoed[#echoed + 1] = text
	end,
	GetTimerMicros = function()
		return clock
	end,
	DiffTimers = function(to, from)
		return to - from
	end,
	GetGameFrame = function()
		return frame
	end,
	GetConfigInt = function(_, default)
		return default
	end,
	SetConfigInt = function() end,
}
Script = { UpdateCallIn = function() end }
Platform = { isHeadless = true }
gl = {
	DepthTest = function() end,
}

local drew = {}
local function widget(file)
	return {
		whInfo = { basename = file },
		DrawScreen = function(self)
			drew[#drew + 1] = file
			self.list = self.list or gl.CreateList(gl.Rect, 0, 0, 1, 1)
			gl.CallList(self.list)
		end,
	}
end

-- BAR's unit groups bar: twice a second it asks for a new picture, and its next Update takes back
-- what no draw has seen.
local groups = { sec = 0, asked = 0, drawn = 0, updates = 0, whInfo = { basename = "gui_groups.lua" } }
function groups:Update(dt)
	self.updates, self.redraw = self.updates + 1, false
	self.sec = self.sec + dt
	if self.sec > 0.5 then
		self.sec, self.redraw, self.asked = 0, true, self.asked + 1
	end
end
function groups:DrawScreen()
	self.drawn = self.drawn + (self.redraw and 1 or 0)
	self.redraw = false
end

local widgetHandler = { DrawScreenList = { widget("gui_panel.lua"), widget("gui_other.lua"), groups } }
widgetHandler.widgets = widgetHandler.DrawScreenList
widgetHandler.WG = {}
function widgetHandler:SetViewSize() end
function widgetHandler:InsertWidgetRaw() end
local updates, frameMs = 0, 0
function widgetHandler:Update()
	updates = updates + 1
	groups:Update(frameMs / 1000)
end
Update = function()
	return widgetHandler:Update()
end

local published, taken = {}, {}
local input = { "view 1280 720" }
BarWebUI = {
	TakeInput = function()
		taken[#taken + 1] = true
		return input
	end,
	Publish = function(list, ms, stats)
		published[#published + 1] = { list = list, stats = stats }
		return true
	end,
}

-- BAR's key, text and console call-ins (the handler's methods; it sets LuaUI's globals from them
-- as BAR's does), in the order LuaUI hears them.
local heard, consoled = {}, {}
function widgetHandler:KeyPress(key)
	heard[#heard + 1] = "KeyPress " .. key
end
function widgetHandler:KeyRelease() end
function widgetHandler:SelectionChanged() end
function widgetHandler:AddConsoleLine(message)
	consoled[#consoled + 1] = message
end
function widgetHandler:UpdateCallIn(name)
	local method = self[name]
	_G[name] = function(...)
		return method(self, ...)
	end
end
widgetHandler:UpdateCallIn("KeyPress")
widgetHandler:UpdateCallIn("AddConsoleLine")
TextInput = function(text)
	heard[#heard + 1] = "TextInput " .. text
end

local Bridge = h.load("bridge.lua")
Bridge.Install()
Bridge.Attach()

-- One round of the engine's loop: LuaUI's Update, then its DrawScreen.
local function drawAfter(ms)
	clock, frameMs = clock + ms, ms
	Update()
	DrawScreen()
end

-- The page's word that it read a list; 0 names none that holds definitions.
local function pageReads()
	local before = input
	input = { "seen 0" }
	Update()
	input = before
end

h.test("the 2D subset is complete and this LuaUI stays headless to BAR's handler", function()
	h.eq(#echoed, 0, "reports")
	h.eq(Platform.isHeadless, true)
end)

h.test("Update takes the page's input first, then runs BAR's", function()
	widgetHandler.WG.topbar = {}
	Update()
	h.eq(#taken, 1, "input taken")
	h.eq(updates, 1, "BAR's Update")
	input = {}
end)

h.test("without the top bar's buttons admitted, BAR's widgets find its answers for them", function()
	h.eq(widgetHandler.WG.topbar.showingQuit(), nil)
	h.eq(widgetHandler.WG.topbar.getShowButtons(), false)
end)

h.test("a draw tick draws the admitted panel alone and publishes its list and statistics", function()
	drawAfter(20)
	h.eq(table.concat(drew, " "), "gui_panel.lua")
	local first = published[1]
	h.eq(first.list:match("^U 4 1280 720 %d+\n"), "U 4 1280 720 1\n")
	h.eq(#h.records(first.list, "G"), 1, "one rectangle")
	h.eq(first.stats:match("T gui_panel.lua 1 "), "T gui_panel.lua 1 ")
end)

h.test("nothing is drawn until the page has read the last list, for 100 ms at most", function()
	drawAfter(20)
	h.eq(#published, 1, "unread")
	drawAfter(80)
	h.eq(#published, 2, "after 100 ms")
end)

h.test("a list that stays the same is published once; the statistics every tick", function()
	pageReads()
	drawAfter(20)
	h.eq(#published, 3, "draw ticks")
	h.eq(published[3].list, nil)
	h.eq(published[3].stats:match("T gui_panel.lua 3 "), "T gui_panel.lua 3 ")
end)

h.test("a draw within 5 ms of the last is left out", function()
	drawAfter(3)
	h.eq(#published, 3)
end)

h.test("once the page has read a list, the next ones refer to the definitions it carried", function()
	input = { "seen " .. published[1].list:match("^U %S+ %S+ %S+ (%d+)") }
	Update()
	drawAfter(20)
	h.eq(#h.records(published[4].list, "D"), 0, "definitions")
	h.eq(#h.records(published[4].list, "="), 1, "references")
end)

h.test("a numbered press is answered first in the statistics, drawn at once", function()
	MousePress = function()
		return true
	end
	drawAfter(20)
	local before = #published
	input = { "press 10 20 1 4", "release 10 20 1" }
	Update()
	input = {}
	drawAfter(1)
	h.eq(#published, before + 1, "drawn within 5 ms of the last: an answer waits")
	h.eq(published[#published].stats:match("^[^\n]*"), "P 4 1")
	h.eq(published[#published].stats:match("\n(T) gui_panel.lua"), "T", "then the panels")
	drawAfter(1)
	h.eq(#published, before + 1, "no new answer: the next draw waits again")
	MousePress = nil
end)

h.test("a key press first hands LuaUI the lines sent before it: a key's text keeps its order", function()
	input = { "text 68" }
	KeyPress(105)
	input = { "text 69" }
	KeyPress(13)
	input = {}
	h.eq(table.concat(heard, ", "), "TextInput h, KeyPress 105, TextInput i, KeyPress 13")
end)

h.test("the engine's lines for the page stay out of BAR's console", function()
	AddConsoleLine("[RenderInterface] commands: 1 applied up to 4, 0 refused, 1 selected", 3)
	AddConsoleLine("[f=0000786] [RenderInterface] commands: 2 applied up to 5, 0 refused, 1 selected", 3)
	AddConsoleLine("[bar-web UI] draw: oops", 3)
	AddConsoleLine("[f=0000012] [net-player] game start after 5.6 s", 3)
	AddConsoleLine("[f=0000790] Warning: [RenderInterface] the data source failed", 2)
	AddConsoleLine('[f=0000790] Warning: [LoadSoundFile] could not load sound "xplomed2" from {Unit,Weapon}Def', 2)
	AddConsoleLine("[f=0000790] EnableWidget(), could not find widget: CameraShake", 3)
	AddConsoleLine("[f=0047500] [EOH::DestroySkirmishAI(id=0)]", 3)
	AddConsoleLine("[f=0004110] " .. ("%35s|%18s|%s"):format("Part", "Total Time", "Time of the last 0.5s"), 3)
	AddConsoleLine("[f=0004110] " .. ("%35s %16.2fms %5.2f%%"):format("Misc::Profiler::AddTime", 41.69, 0), 3)
	AddConsoleLine(("%35s %16.2fms %5.2f%%"):format("Sim", 3736.86, 1.76), 3)
	AddConsoleLine("<Player> Allies: hi", 3)
	h.eq(table.concat(consoled, "|"), "<Player> Allies: hi")
end)

h.test("the statistics say V and the team the engine views as", function()
	local mine = Spring.GetMyTeamID
	Spring.GetMyTeamID = function()
		return 3
	end
	drawAfter(20)
	h.eq(published[#published].stats:find("V 3\n", 1, true) ~= nil, true)
	Spring.GetMyTeamID = mine
end)

h.test("the statistics say K 1 while BAR's chat input is open", function()
	local open = true
	widgetHandler.WG.chat = {
		isInputActive = function()
			return open
		end,
	}
	drawAfter(20)
	h.eq(published[#published].stats:find("K 1\n", 1, true) ~= nil, true, "open")
	open = false
	drawAfter(20)
	h.eq(published[#published].stats:find("K 1", 1, true), nil, "closed")
	widgetHandler.WG.chat = nil
end)

-- The draws in a second of the engine's loop while the simulation stands still.
local function drawsInRest()
	local before = #published
	for _ = 1, 50 do
		drawAfter(20)
	end
	return #published - before
end

h.test("resting, the panels are drawn ten times a second", function()
	drawsInRest()
	h.eq(drawsInRest(), 10)
end)

h.test("resting, what the player does is drawn at the next chance", function()
	local stirs = {
		["the page's input"] = function()
			input = { "move 5 5" }
			Update()
			input = {}
		end,
		["a key"] = function()
			KeyPress(105)
		end,
		["a selection"] = function()
			SelectionChanged({ 1 })
		end,
		["the game going on"] = function()
			frame = frame + 1
		end,
	}
	for what, stir in pairs(stirs) do
		drawsInRest()
		local before = #published
		stir()
		drawAfter(5)
		h.eq(#published, before + 1, what)
	end
end)

h.test("the page's word that it read a list, or of the music, and console lines end no rest", function()
	drawsInRest()
	local before = #published
	AddConsoleLine("Input grabbing is enabled!", 3) -- a BAR widget has the engine say it twice a second
	input = { "seen 1", "music 1 2 3" }
	Update()
	input = {}
	drawAfter(5)
	h.eq(#published, before)
end)

-- How many of the groups bar's requests were drawn in three seconds of rounds of `ms`.
local function requestsDrawn(ms, eachRound)
	groups.asked, groups.drawn = 0, 0
	for _ = 1, 3000 / ms do
		eachRound()
		drawAfter(ms)
	end
	h.eq(groups.asked >= 4, true, "requests")
	return groups.drawn - groups.asked
end

h.test("each change a panel asks for is drawn, whatever keeps the bridge from drawing", function()
	local slow = {
		["the page reads no list"] = function()
			frame = frame + 1
		end,
		["a paused game"] = pageReads,
		["a round within 5 ms of the last draw"] = function()
			frame = frame + 1
			pageReads()
		end,
	}
	for what, eachRound in pairs(slow) do
		h.eq(requestsDrawn(3, eachRound), 0, what)
	end
end)

h.test("a press between two draws takes no request from the panels", function()
	MousePress = function() end
	groups.asked, groups.drawn, groups.sec = 0, 0, 0.6
	input = { "press 11 21 1 5" }
	drawAfter(20)
	input = {}
	h.eq(groups.asked, 1, "requests")
	h.eq(groups.drawn, 1, "drawn")
	MousePress = nil
end)

h.done()
