local h = dofile("tests/unit/barui-lua/harness.lua")
local Profile = h.load("profile.lua")

-- A clock and a memory count that a test moves by hand: each elapsed() is the time since `started`.
local clock = { t = 0, kb = 0 }
local function newProfile()
	return Profile.New(function()
		return clock.t
	end, function(started)
		return clock.t - started
	end, function()
		return clock.kb
	end)
end

local function widget(file, callIns)
	local w = { whInfo = { basename = file } }
	for name, fn in pairs(callIns) do
		w[name] = fn
	end
	return w
end

h.test("a wrapped function is timed and passes its results through", function()
	local p = newProfile()
	local fn = Profile.Wrap(p, "k", function(a, b)
		clock.t = clock.t + 2
		clock.kb = clock.kb + 5
		return a + b, "x"
	end)
	local sum, x = fn(1, 2)
	h.eq(sum, 3, "result")
	h.eq(x, "x", "second result")
	h.eq(p.entries.k.calls, 1, "calls")
	h.eq(p.entries.k.ms, 2, "ms")
	h.eq(p.entries.k.kb, 5, "KB allocated")
end)

h.test("the handler's call-ins are the names of its widget lists", function()
	local handler = { GameFrameList = {}, DrawScreenList = {}, widgets = {}, knownWidgets = {} }
	local names = Profile.CallInsOf(handler)
	h.eq(table.concat(names, " "), "DrawScreen GameFrame")
end)

h.test("every widget's call-ins are timed, those inserted later too", function()
	local p = newProfile()
	local a = widget("a.lua", {
		GameFrame = function()
			clock.t = clock.t + 1
		end,
	})
	local handler = { GameFrameList = {}, widgets = { a } }
	function handler:InsertWidgetRaw(w)
		self.widgets[#self.widgets + 1] = w
	end
	Profile.WrapHandler(p, handler)
	local b = widget("b.lua", {
		GameFrame = function()
			clock.t = clock.t + 3
		end,
	})
	handler:InsertWidgetRaw(b)
	a:GameFrame()
	b:GameFrame()
	b:GameFrame()
	h.eq(p.entries["a.lua:GameFrame"].ms, 1, "a")
	h.eq(p.entries["b.lua:GameFrame"].calls, 2, "b calls")
	h.eq(p.entries["b.lua:GameFrame"].ms, 6, "b")
end)

h.test("the text has the engine's values, then the largest totals first", function()
	local p = newProfile()
	p.entries["a.lua:Update"] = { calls = 10, ms = 1.5, kb = 3 }
	p.entries["b.lua:GameFrame"] = { calls = 5, ms = 7.25, kb = 0.4 }
	p.entries["c.lua:Unused"] = { calls = 0, ms = 0, kb = 0 }
	local text = Profile.Text(p, { { "frame", 300 }, { "Sim", 12.5 } })
	h.eq(text, "E frame 300\nE Sim 12.5\nC b.lua:GameFrame 5 7.25 0\nC a.lua:Update 10 1.5 3")
end)

h.test("the text stops before the statistics' room is used up", function()
	local p = newProfile()
	for i = 1, 500 do
		p.entries["widget_" .. i .. ".lua:GameFrame"] = { calls = 1, ms = i, kb = 0 }
	end
	local text = Profile.Text(p, {})
	h.eq(#text <= 2400, true, "fits")
	h.eq(text:match("^C (%S+)"), "widget_500.lua:GameFrame", "largest first")
end)

h.done()
