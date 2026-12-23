-- Hooks into BAR's widget handler: guards the admitted panels and keeps the bridge's DrawScreen.
-- Headless, BAR's handler leaves every Draw* global unset, so only the bridge's DrawScreen draws.
-- Panel call-ins run inside Record.Enter/Leave so the recorder knows whose code calls gl.

local Panels = {}

-- main.lua keeps the handler only in a local that its global Update closes over.
function Panels.HandlerOf(update)
	for i = 1, math.huge do
		local name, value = debug.getupvalue(update, i)
		if name == nil then
			return nil
		end
		if name == "widgetHandler" and type(value) == "table" then
			return value
		end
	end
end

function Panels.FileOf(widget)
	local info = widget.whInfo
	return info and info.basename
end

local function asPanel(record, panel, fn)
	local function leave(outer, ok, ...)
		record.Leave(outer)
		if not ok then
			error((...), 0)
		end
		return ...
	end
	return function(...)
		return leave(record.Enter(panel), pcall(fn, ...))
	end
end

function Panels.Wrap(widget, record)
	if widget.__barWebPanel then
		return
	end
	local panel = Panels.FileOf(widget)
	for key, fn in pairs(widget) do
		if type(fn) == "function" then
			widget[key] = asPanel(record, panel, fn)
		end
	end
	widget.__barWebPanel = true
end

-- Also for widgets inserted later, before their Initialize runs.
local function forEachPanel(handler, admitted, change)
	for _, widget in ipairs(handler.widgets or {}) do
		if admitted[Panels.FileOf(widget)] then
			change(widget)
		end
	end
	local insert = handler.InsertWidgetRaw
	handler.InsertWidgetRaw = function(self, widget, ...)
		if widget and admitted[Panels.FileOf(widget)] then
			change(widget)
		end
		return insert(self, widget, ...)
	end
end

function Panels.Guard(handler, admitted, record)
	forEachPanel(handler, admitted, function(widget)
		Panels.Wrap(widget, record)
	end)
end

-- BAR's panels count on a draw after each Update: the groups bar's next Update takes back the
-- redraw it asked for. So a panel has no Update in a round that `drawing` says is not drawn, and
-- its next one gets that round's time too.
function Panels.UpdateWhenDrawn(handler, admitted, drawing)
	forEachPanel(handler, admitted, function(widget)
		local update = widget.Update
		if type(update) ~= "function" then
			return
		end
		local waited = 0
		widget.Update = function(self, dt)
			waited = waited + (dt or 0)
			if drawing() then
				local seconds = waited
				waited = 0
				return update(self, seconds)
			end
		end
	end)
end

-- BAR draws its DrawScreen list backwards.
function Panels.Drawn(handler, admitted)
	local list, drawn = handler.DrawScreenList or {}, {}
	for i = #list, 1, -1 do
		local widget = list[i]
		if admitted[Panels.FileOf(widget)] then
			drawn[#drawn + 1] = widget
		end
	end
	return drawn
end

local function localOf(level, wanted)
	for i = 1, math.huge do
		local name, value = debug.getlocal(level, i)
		if name == nil then
			return nil
		end
		if name == wanted and type(value) == "table" then
			return value
		end
	end
end

local function without(requires, capability)
	local rest = {}
	for _, req in ipairs(requires) do
		if req ~= capability then
			rest[#rest + 1] = req
		end
	end
	return rest
end

-- An admitted panel's Initialize looks these up in the order list. An entry alone loads nothing.
function Panels.Assume(handler, names)
	local order = handler and handler.orderList
	for _, name in ipairs(names) do
		if order and order[name] == nil then
			order[name] = 1
		end
	end
end

-- Wraps BAR's Platform.check. Level 3 is the handler's InsertWidgetRaw, which holds `widget`.
function Panels.CheckInserting(check, passes, admitted)
	return function(requires)
		local widget = localOf(3, "widget")
		local file = widget and Panels.FileOf(widget)
		local panel = file and admitted[file]
		if panel and panel.assumes then
			Panels.Assume(localOf(3, "self"), panel.assumes)
		end
		if check(requires) then
			return true
		end
		local capability = file and passes[file]
		return capability ~= nil and check(without(requires, capability))
	end
end

-- Lets `passes` load without a capability they need only for debug drawing.
-- BAR's init.lua sets Platform.check after Install and barwidgets.lua keeps it in a local,
-- so it is wrapped as it is set.
function Panels.WatchInserts(platform, passes, admitted)
	local meta = getmetatable(platform) or {}
	local set = meta.__newindex or rawset
	meta.__newindex = function(t, key, value)
		if key == "check" and type(value) == "function" then
			value = Panels.CheckInserting(value, passes, admitted)
		end
		set(t, key, value)
	end
	setmetatable(platform, meta)
end

local SAVE_SECONDS = 3

-- BAR saves widget config data only at shutdown, which a page never sees. This saves it while
-- the settings window is open and when it closes, without the widget on/off order.
function Panels.SaveSettings(handler, clock, seconds)
	local wasOpen, last = false, nil
	local function save()
		local blank = handler.__blankOutOrder
		handler.__blankOutOrder = true
		local ok, err = pcall(handler.SaveConfigData, handler)
		handler.__blankOutOrder = blank
		if not ok then
			Spring.Echo("[bar-web UI] saving the settings: " .. tostring(err))
		end
	end
	return function()
		local window = handler.WG and handler.WG.options
		local open = window ~= nil and window.isvisible() == true
		local now = clock()
		last = open and (last or now) or nil
		if (wasOpen and not open) or (open and now - last >= (seconds or SAVE_SECONDS)) then
			last = open and now or nil
			save()
		end
		wasOpen = open
	end
end

-- BAR's handler unsets DrawScreen, headless, on every call-in update, so it is set again.
function Panels.KeepDrawScreen(handler, drawScreen)
	local function set()
		DrawScreen = drawScreen
		Script.UpdateCallIn("DrawScreen")
	end
	local update = handler.UpdateCallIn
	handler.UpdateCallIn = function(self, name, ...)
		local result = update(self, name, ...)
		if name == "DrawScreen" then
			set()
		end
		return result
	end
	set()
end

-- Wraps the method, not the global: BAR's handler resets globals from methods on every update.
function Panels.WrapCallIn(handler, name, wrap)
	local method = handler[name]
	if type(method) ~= "function" then
		return
	end
	handler[name] = wrap(method)
	handler:UpdateCallIn(name)
end

local MOUSE_CALL_INS = { "MousePress", "MouseMove", "MouseRelease" }

-- The page does these widgets' mouse work, so a press over the world stays the page's.
function Panels.LeaveMouseToPage(handler, files)
	local page = {}
	for _, file in ipairs(files) do
		page[file] = true
	end
	for _, widget in ipairs(handler.widgets or {}) do
		if page[Panels.FileOf(widget)] then
			for _, name in ipairs(MOUSE_CALL_INS) do
				widget[name] = nil
				handler:UpdateWidgetCallInRaw(name, widget)
			end
		end
	end
end

return Panels
