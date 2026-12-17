local h = dofile("tests/unit/barui-lua/harness.lua")
local dir = arg[1] or "pages/player/barui/lua/"

-- The engine's globals as far as the bridge uses them.
local ADMITTED = { ["gui_panel.lua"] = { ms = 5, bytes = 100000 } }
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
local sinceLastDraw = 20 -- ms, what DiffTimers answers
local echoed = {}
Spring = {
	Echo = function(text)
		echoed[#echoed + 1] = text
	end,
	GetTimerMicros = function()
		return 0
	end,
	DiffTimers = function()
		return sinceLastDraw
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

local widgetHandler = { DrawScreenList = { widget("gui_panel.lua"), widget("gui_other.lua") } }
widgetHandler.widgets = widgetHandler.DrawScreenList
widgetHandler.WG = {}
function widgetHandler:SetViewSize() end
function widgetHandler:InsertWidgetRaw() end
function widgetHandler:Update() end
local updates = 0
Update = function()
	updates = updates + 1
	return widgetHandler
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

h.test("the 2D subset is complete and this LuaUI stays headless to BAR's handler", function()
	h.eq(#echoed, 0, "reports")
	h.eq(Platform.isHeadless, true)
end)

h.test("Update takes the page's input first, then runs BAR's", function()
	widgetHandler.WG.topbar = {}
	Update()
	h.eq(#taken, 1, "input taken")
	h.eq(updates, 1, "BAR's Update")
end)

h.test("without the top bar's buttons admitted, BAR's widgets find its answers for them", function()
	h.eq(widgetHandler.WG.topbar.showingQuit(), nil)
	h.eq(widgetHandler.WG.topbar.getShowButtons(), false)
end)

h.test("a draw tick draws the admitted panel alone and publishes its list and statistics", function()
	DrawScreen()
	h.eq(table.concat(drew, " "), "gui_panel.lua")
	local first = published[1]
	h.eq(first.list:match("^U 4 1280 720 %d+\n"), "U 4 1280 720 1\n")
	h.eq(#h.records(first.list, "G"), 1, "one rectangle")
	h.eq(first.stats:match("T gui_panel.lua 1 "), "T gui_panel.lua 1 ")
end)

h.test("a list that stays the same is published once; the statistics every tick", function()
	DrawScreen()
	h.eq(#published, 2, "draw ticks")
	h.eq(published[2].list, nil)
	h.eq(published[2].stats:match("T gui_panel.lua 2 "), "T gui_panel.lua 2 ")
end)

h.test("a draw within 5 ms of the last is left out", function()
	sinceLastDraw = 3
	DrawScreen()
	h.eq(#published, 2)
	sinceLastDraw = 20
end)

h.test("once the page has read a list, the next ones refer to the definitions it carried", function()
	input = { "seen " .. published[1].list:match("^U %S+ %S+ %S+ (%d+)") }
	Update()
	DrawScreen()
	h.eq(#h.records(published[3].list, "D"), 0, "definitions")
	h.eq(#h.records(published[3].list, "="), 1, "references")
end)

h.test("a numbered press is answered first in the statistics, drawn at once", function()
	MousePress = function()
		return true
	end
	DrawScreen()
	local before = #published
	sinceLastDraw = 1
	input = { "press 10 20 1 4", "release 10 20 1" }
	Update()
	input = {}
	DrawScreen()
	h.eq(#published, before + 1, "drawn within 5 ms of the last: an answer waits")
	h.eq(published[#published].stats:match("^[^\n]*"), "P 4 1")
	h.eq(published[#published].stats:match("\n(T) gui_panel.lua"), "T", "then the panels")
	DrawScreen()
	h.eq(#published, before + 1, "no new answer: the next draw waits again")
	sinceLastDraw = 20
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
	AddConsoleLine("<Player> Allies: hi", 3)
	h.eq(table.concat(consoled, "|"), "<Player> Allies: hi")
end)

h.test("the statistics say V and the team the engine views as", function()
	local mine = Spring.GetMyTeamID
	Spring.GetMyTeamID = function()
		return 3
	end
	DrawScreen()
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
	DrawScreen()
	h.eq(published[#published].stats:find("K 1\n", 1, true) ~= nil, true, "open")
	open = false
	DrawScreen()
	h.eq(published[#published].stats:find("K 1", 1, true), nil, "closed")
	widgetHandler.WG.chat = nil
end)

h.done()
