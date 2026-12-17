-- Input lines that mirror the page's settings into BAR's settings window:
--   widget on|off <name>   switch a widget, as the window's switch does
--   config <key> <int>     set an engine config key
--   toggle <window>        open or close options or keybinds through WG.<window>.toggle

local Switches = {}

local function setWidget(handler, on, name)
	if on and not handler.knownWidgets[name].active then
		handler:EnableWidget(name)
	elseif not on and handler.knownWidgets[name].active then
		handler:DisableWidget(name)
	end
end

local lines = {}

-- The name may hold spaces.
function lines.widget(handler, w)
	local name = table.concat(w, " ", 3)
	if handler.knownWidgets[name] then
		setWidget(handler, w[2] == "on", name)
	end
end

function lines.config(_, w)
	local value = tonumber(w[3])
	if w[2] and value then
		Spring.SetConfigInt(w[2], value)
	end
end

local WINDOWS = { options = true, keybinds = true }

function lines.toggle(handler, w)
	local api = WINDOWS[w[2]] and handler.WG and handler.WG[w[2]]
	if api and api.toggle then
		api.toggle()
	end
end

function Switches.Handle(handler, line)
	local w = {}
	for word in line:gmatch("%S+") do
		w[#w + 1] = word
	end
	local run = w[1] and lines[w[1]]
	if run then
		run(handler, w)
	end
	return run ~= nil
end

return Switches
