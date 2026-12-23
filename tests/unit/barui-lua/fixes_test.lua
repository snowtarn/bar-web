local h = dofile("tests/unit/barui-lua/harness.lua")
local Fixes = h.load("fixes.lua")

local function fileOf(widget)
	return widget.file
end

local function viewOf(height)
	return {
		GetViewGeometry = function()
			return 1280, height
		end,
	}
end

local function playerList()
	local widget = { file = "gui_advplayerslist.lua", layouts = 0 }
	widget.SetMaxPlayerNameWidth = function()
		return 120
	end
	widget.SetModulesPositionX = function()
		widget.layouts = widget.layouts + 1
	end
	return widget
end

local function handlerWith(widgets)
	return { widgets = widgets, InsertWidgetRaw = function() end }
end

local function widthAt(height)
	local widget = playerList()
	Fixes.Install(handlerWith({ widget }), fileOf, viewOf(height), {})
	return widget.SetMaxPlayerNameWidth()
end

h.test("the name column grows with BAR's larger names on a low screen", function()
	h.eq(widthAt(960), 132)
end)

h.test("the column grows by a fifth at most", function()
	h.eq(widthAt(400), 144)
end)

h.test("a screen 1200 high or more keeps BAR's width", function()
	h.eq(widthAt(1440), 120)
end)

h.test("a loaded players list is laid out again", function()
	local widget = playerList()
	Fixes.Install(handlerWith({ widget }), fileOf, viewOf(800), {})
	h.eq(widget.layouts, 1)
end)

h.test("one inserted later is widened before it starts", function()
	local handler, widget = handlerWith({}), playerList()
	Fixes.Install(handler, fileOf, viewOf(960), {})
	handler:InsertWidgetRaw(widget)
	h.eq(widget.SetMaxPlayerNameWidth(), 132)
	h.eq(widget.layouts, 0)
end)

-- BAR's window: it keeps every click on it while it is open.
local function missionWindow()
	local widget = { file = "gui_mission_info.lua", open = true }
	widget.MousePress = function()
		return widget.open
	end
	widget.WG = {
		missioninfo = {
			toggle = function(open)
				widget.open = open
			end,
		},
	}
	return widget
end

local function clickedAt(frame)
	local widget = missionWindow()
	local spring = {
		GetGameFrame = function()
			return frame
		end,
	}
	Fixes.Install(handlerWith({ widget }), fileOf, spring, {})
	return widget:MousePress(10, 10, 1), widget
end

h.test("a click on the mission window closes it before the game starts", function()
	local taken, widget = clickedAt(0)
	h.eq(taken, true, "the click places nothing")
	h.eq(widget.open, false)
	h.eq(widget:MousePress(10, 10, 1), false, "the next one is free")
end)

h.test("once the game runs a click leaves the mission window open", function()
	local _, widget = clickedAt(1)
	h.eq(widget.open, true)
end)

local function musicStripWith(admitted)
	local widget = { file = "gui_advplayerslist_music_new.lua", shown = true }
	function widget:SetConfigData(data)
		self.shown = data.showGUI
	end
	Fixes.Install(handlerWith({ widget }), fileOf, {}, admitted)
	return widget.shown
end

h.test("the music strip shows only with the players list it hangs on", function()
	h.eq(musicStripWith({ ["gui_advplayerslist.lua"] = {} }), true)
	h.eq(musicStripWith({}), false)
end)

h.done()
