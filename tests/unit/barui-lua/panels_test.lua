local h = dofile("tests/unit/barui-lua/harness.lua")
local Record = h.load("record.lua")
local Panels = h.load("panels.lua")

local scriptCallIns = {}
Script = {
	UpdateCallIn = function(name)
		scriptCallIns[#scriptCallIns + 1] = name
	end,
}

local gl = {
	DepthTest = function()
		return "engine"
	end,
}
Record.Install(gl)
Record.Guard(gl)

local function widget(file)
	return {
		whInfo = { basename = file },
		Update = function()
			return gl.DepthTest()
		end,
		DrawScreen = function() end,
	}
end

local ADMITTED = { ["gui_panel.lua"] = { ms = 1, bytes = 100 } }

-- A handler as BAR's, as far as the bridge uses it.
local function handlerWith(...)
	local handler = { widgets = { ... }, DrawScreenList = { ... } }
	function handler:InsertWidgetRaw(w)
		self.widgets[#self.widgets + 1] = w
		if w.Initialize then
			w:Initialize()
		end
	end
	function handler:UpdateCallIn(name)
		if name == "DrawScreen" then
			DrawScreen = nil
		end
	end
	return handler
end

h.test("BAR's handler is found through main.lua's Update", function()
	local widgetHandler = handlerWith()
	local update = function()
		return widgetHandler
	end
	h.eq(Panels.HandlerOf(update), widgetHandler)
	h.eq(Panels.HandlerOf(function() end), nil)
end)

h.test("an admitted panel's call-ins run as its code; another widget's do not", function()
	local panel, other = widget("gui_panel.lua"), widget("gui_other.lua")
	Panels.Guard(handlerWith(panel, other), ADMITTED, Record)
	h.eq(panel.Update(), nil, "refused to the panel")
	h.eq(other.Update(), "engine", "the engine's for the other")
	h.eq(Record.Unsupported()["gui_panel.lua"].DepthTest, 1)
end)

h.test("a panel inserted later is guarded before its Initialize runs", function()
	local handler = handlerWith()
	Panels.Guard(handler, ADMITTED, Record)
	local panel = widget("gui_panel.lua")
	local got
	panel.Initialize = function()
		got = gl.DepthTest()
	end
	handler:InsertWidgetRaw(panel)
	h.eq(got, nil)
end)

h.test("only admitted panels are drawn, in BAR's order", function()
	local a, b, other = widget("gui_panel.lua"), widget("gui_panel.lua"), widget("gui_other.lua")
	local drawn = Panels.Drawn(handlerWith(a, other, b), ADMITTED)
	h.eq(#drawn, 2)
	h.eq(drawn[1], b)
	h.eq(drawn[2], a)
end)

h.test("the bridge's DrawScreen stays when the handler updates its call-ins", function()
	local handler = handlerWith()
	local draw = function() end
	Panels.KeepDrawScreen(handler, draw)
	handler:UpdateCallIn("DrawScreen")
	h.eq(DrawScreen, draw)
	h.eq(scriptCallIns[#scriptCallIns], "DrawScreen")
end)

-- BAR's handler's check of a widget's capabilities, as InsertWidgetRaw calls it (not a tail call).
local function insertChecked(check, widget, handler)
	local self = handler -- InsertWidgetRaw's own `self`
	local passed = check(widget.whInfo.depends)
	return passed
end

h.test("the mouse call-ins of a widget whose mouse is the page's leave the handler", function()
	local formations, panel = widget("cmd_formations.lua"), widget("gui_panel.lua")
	for _, w in ipairs({ formations, panel }) do
		w.MousePress, w.MouseRelease = function() end, function() end
	end
	local handler = handlerWith(formations, panel)
	local updated = {}
	function handler:UpdateWidgetCallInRaw(name, w)
		updated[#updated + 1] = name .. " " .. Panels.FileOf(w) .. " " .. tostring(w[name])
	end
	Panels.LeaveMouseToPage(handler, { "cmd_formations.lua" })
	h.eq(
		table.concat(updated, ", "),
		"MousePress cmd_formations.lua nil, MouseMove cmd_formations.lua nil, MouseRelease cmd_formations.lua nil"
	)
	h.eq(type(panel.MousePress), "function", "another widget keeps its own")
end)

h.test("a support widget on the passes loads without its capability; others do not", function()
	local hasNone = function(requires)
		return #requires == 0
	end
	local check = Panels.CheckInserting(hasNone, { ["api_tracker.lua"] = "gl4" }, {})
	local tracker = { whInfo = { basename = "api_tracker.lua", depends = { "gl4" } } }
	local other = { whInfo = { basename = "gui_other.lua", depends = { "gl4" } } }
	local shaders = { whInfo = { basename = "api_tracker.lua", depends = { "gl4", "shaders" } } }
	h.eq(insertChecked(check, tracker), true, "the tracker")
	h.eq(insertChecked(check, other), false, "another widget")
	h.eq(insertChecked(check, shaders), false, "a capability not on the passes")
end)

h.test("the check is wrapped when BAR's init sets it", function()
	local platform = {}
	Panels.WatchInserts(platform, { ["api_tracker.lua"] = "gl4" }, {})
	platform.check = function(requires)
		return #requires == 0
	end
	local tracker = { whInfo = { basename = "api_tracker.lua", depends = { "gl4" } } }
	h.eq(insertChecked(platform.check, tracker), true)
end)

h.test("an admitted panel's assumed widgets are on in the order list, unless it knows them", function()
	local options = { whInfo = { basename = "gui_options.lua", depends = {} } }
	local admitted = { ["gui_options.lua"] = { assumes = { "Pregame UI", "Mex Snap" } } }
	local check = Panels.CheckInserting(function()
		return true
	end, {}, admitted)
	local handler = { orderList = { ["Mex Snap"] = 0 } }
	insertChecked(check, options, handler)
	h.eq(handler.orderList["Pregame UI"], 1, "assumed")
	h.eq(handler.orderList["Mex Snap"], 0, "the player's own entry stays")
	local other = { whInfo = { basename = "gui_other.lua", depends = {} } }
	local plain = { orderList = {} }
	insertChecked(check, other, plain)
	h.eq(next(plain.orderList), nil, "another widget assumes nothing")
end)

local function savingHandler()
	local handler = { saved = {} }
	function handler:SaveConfigData()
		self.saved[#self.saved + 1] = self.__blankOutOrder
	end
	return handler
end

h.test("settings are saved without the order every few seconds while the window is open, and when it closes", function()
	local handler = savingHandler()
	local open, seconds = false, 0
	handler.WG = {
		options = {
			isvisible = function()
				return open
			end,
		},
	}
	local save = Panels.SaveSettings(handler, function()
		return seconds
	end, 3)
	save()
	h.eq(#handler.saved, 0, "closed: nothing")
	open = true
	save()
	seconds = 2
	save()
	h.eq(#handler.saved, 0, "not yet")
	seconds = 3
	save()
	h.eq(#handler.saved, 1, "after the interval")
	h.eq(handler.saved[1], true, "without the order of the widgets")
	h.eq(handler.__blankOutOrder, nil, "the handler's own setting is back")
	seconds = 4
	save()
	h.eq(#handler.saved, 1, "the interval starts again")
	open = false
	save()
	h.eq(#handler.saved, 2, "and when it closes")
end)

h.test("a panel has an Update only in a round that is drawn, with the time since its last", function()
	local seconds, drawing = {}, false
	local function counted(file)
		seconds[file] = {}
		local w = widget(file)
		w.Update = function(_, dt)
			table.insert(seconds[file], dt)
		end
		return w
	end
	local panel, other, later = counted("gui_panel.lua"), counted("gui_other.lua"), counted("gui_later.lua")
	local handler = handlerWith(panel, other)
	Panels.UpdateWhenDrawn(handler, { ["gui_panel.lua"] = {}, ["gui_later.lua"] = {} }, function()
		return drawing
	end)
	handler:InsertWidgetRaw(later)
	for _, round in ipairs({ false, false, true, true }) do
		drawing = round
		for _, w in ipairs({ panel, other, later }) do
			w:Update(1)
		end
	end
	h.eq(table.concat(seconds["gui_panel.lua"], " "), "3 1")
	h.eq(table.concat(seconds["gui_later.lua"], " "), "3 1", "inserted later")
	h.eq(table.concat(seconds["gui_other.lua"], " "), "1 1 1 1", "not a panel")
end)

h.done()
