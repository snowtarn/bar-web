local h = dofile("tests/unit/barui-lua/harness.lua")

local echoed
Spring = {
	Echo = function(text)
		echoed = text
	end,
}
local calls = {}
local takes = {} -- what the widgets answer to MousePress and MouseWheel (default: not taken)
local function recordCall(name)
	return function(...)
		calls[#calls + 1] = { name = name, args = { ... } }
		return takes[name]
	end
end
MousePress, MouseRelease, MouseMove = recordCall("MousePress"), recordCall("MouseRelease"),
	recordCall("MouseMove")
MouseWheel = recordCall("MouseWheel")
Spring.SetActiveCommand = recordCall("SetActiveCommand")
Spring.TraceScreenRay = function()
	return "engine"
end

local Input = h.load("input.lua")
local gl = {}
Input.InstallView(gl)

h.test("the view is the page's", function()
	Input.Handle("view 1280 720")
	local w, height = Spring.GetViewGeometry()
	h.eq(w .. "x" .. height, "1280x720")
	h.eq(table.concat({ gl.GetViewSizes() }, "x"), "1280x720")
end)

-- The names of the calls made since `calls` was emptied.
local function names()
	local out = {}
	for _, c in ipairs(calls) do
		out[#out + 1] = c.name
	end
	return table.concat(out, " ")
end

h.test("a press reaches BAR's MousePress at its place, and the mouse state holds it", function()
	calls = {}
	Input.Handle("press 120 40 1")
	h.eq(calls[1].name, "MousePress")
	h.eq(table.concat(calls[1].args, ","), "120,40,1")
	local x, y, left = Spring.GetMouseState()
	h.eq(x .. "," .. y .. "," .. tostring(left), "120,40,true")
	Input.Handle("release 120 40 1")
end)

h.test("a press is judged by an Update run with the pointer where it is, once for each move", function()
	local order = {}
	Input.RefreshHover = function()
		order[#order + 1] = "Update"
	end
	MousePress = function()
		order[#order + 1] = "MousePress"
	end
	Input.Handle("move 300 200")
	Input.Handle("press 300 200 1")
	Input.Handle("release 300 200 1")
	Input.Handle("press 300 200 1") -- no move since: no second Update
	Input.Handle("release 300 200 1")
	Input.Handle("move 300 200") -- a move back to the same pixel counts
	Input.Handle("press 300 200 1")
	Input.Handle("release 300 200 1")
	Input.Handle("press 20 20 1") -- a press elsewhere without a move line counts too
	Input.Handle("release 20 20 1")
	h.eq(table.concat(order, " "), "Update MousePress MousePress Update MousePress Update MousePress")
	Input.RefreshHover = nil
	MousePress = recordCall("MousePress")
end)

h.test("a refresh runs the widgets' Update with the clock ahead, and the clock is back after", function()
	local before = os.clock
	Input.InstallClock()
	local clock = os.clock
	local base = clock()
	local inside
	Input.WithFreshClock(function()
		inside = clock() - base
	end)
	h.eq(inside >= 0.1, true, "ahead during the refresh")
	h.eq(clock() - base < 0.05, true, "back after it")
	h.eq(pcall(Input.WithFreshClock, function()
		error("boom")
	end), false, "an error passes")
	h.eq(clock() - base < 0.05, true, "back after an error too")
	os.clock = before
end)

h.test("a press a widget takes owns the mouse: its drag and release reach LuaUI", function()
	takes.MousePress = true
	calls = {}
	Input.Handle("press 120 40 1")
	Input.Handle("move 125 42")
	Input.Handle("release 125 42 1")
	Input.Handle("move 130 42")
	h.eq(names(), "MousePress MouseMove MouseRelease")
	h.eq(calls[2].args[3] .. " " .. calls[2].args[4] .. " " .. calls[2].args[5], "5 2 1", "dx dy button")
	takes.MousePress = nil
end)

h.test("a press no widget takes is the world's: LuaUI hears neither its drag nor its release", function()
	calls = {}
	Input.Handle("press 120 40 3")
	Input.Handle("move 125 42")
	Input.Handle("release 125 42 3")
	h.eq(names(), "MousePress")
	local _, _, _, _, right = Spring.GetMouseState()
	h.eq(right, false, "the button is up again")
end)

h.test("LuaUI owns the mouse until every button is up", function()
	takes.MousePress = true
	Input.Handle("press 10 10 1")
	takes.MousePress = nil
	Input.Handle("press 10 10 3")
	calls = {}
	Input.Handle("release 10 10 3")
	Input.Handle("release 10 10 1")
	Input.Handle("move 20 20")
	h.eq(names(), "MouseRelease MouseRelease")
end)

h.test("numbered presses and wheel turns are answered, the last eight kept", function()
	h.eq(Input.AnswerLine(), nil, "nothing numbered yet")
	takes.MousePress = true
	Input.Handle("press 10 10 1 7")
	Input.Handle("release 10 10 1")
	takes.MousePress = nil
	Input.Handle("press 10 10 1 8")
	Input.Handle("release 10 10 1")
	takes.MouseWheel = true
	Input.Handle("wheel 10 10 1 9")
	takes.MouseWheel = nil
	h.eq(Input.AnswerLine(), "P 7 1 8 0 9 1")
	for n = 10, 16 do
		Input.Handle("wheel 10 10 -1 " .. n)
	end
	h.eq(Input.AnswerLine(), "P 9 1 10 0 11 0 12 0 13 0 14 0 15 0 16 0")
	h.eq(Input.answers.count, 10, "answers given")
end)

h.test("a trace at the pointer hits what the page saw there", function()
	Input.Handle("move 300 200 unit 42 ground 100.5 20 300")
	h.eq(table.concat({ Spring.TraceScreenRay(300, 200) }, " "), "unit 42")
	local kind, point = Spring.TraceScreenRay(300, 200, true)
	h.eq(kind .. " " .. table.concat(point, " "), "ground 100.5 20 300", "only coordinates")
	Input.Handle("move 310 200 ground 1 2 3")
	h.eq(Spring.TraceScreenRay(310, 200), "ground")
	Input.Handle("move 320 200")
	h.eq(Spring.TraceScreenRay(320, 200), nil, "nothing there")
end)

h.test("a trace elsewhere is the engine's", function()
	Input.Handle("move 300 200 feature 7 ground 1 2 3")
	h.eq(Spring.TraceScreenRay(10, 10), "engine")
end)

h.test("a pointer that left the view is over nothing", function()
	Input.Handle("move 300 200 feature 7 ground 1 2 3")
	Input.Handle("leave")
	local x, y = Spring.GetMouseState()
	h.eq(x .. "," .. y, "-1,-1")
	h.eq(Spring.TraceScreenRay(x, y), nil)
end)

local function offscreen()
	return (select(6, Spring.GetMouseState()))
end

h.test("the pointer is off screen only once a mouse left the window", function()
	h.eq(h.load("input.lua").mouse.offscreen, false, "before any move")
	Input.Handle("press 300 200 1")
	Input.Handle("release 300 200 1")
	Input.Handle("leave")
	h.eq(offscreen(), false, "a finger lifted")
	Input.Handle("offscreen")
	h.eq(offscreen(), true, "a mouse gone")
	Input.Handle("move 300 200")
	h.eq(offscreen(), false, "back again")
end)

h.test("the wheel reaches BAR's MouseWheel at its place, up or down with its notches", function()
	calls = {}
	Input.Handle("wheel 400 300 2")
	Input.Handle("wheel 400 300 -1")
	h.eq(tostring(calls[1].args[1]) .. "," .. calls[1].args[2], "true,2")
	h.eq(tostring(calls[2].args[1]) .. "," .. calls[2].args[2], "false,-1")
	local x, y = Spring.GetMouseState()
	h.eq(x .. "," .. y, "400,300")
end)

h.test("a key line is not input: keys come through the engine's keyboard", function()
	calls = {}
	Input.Handle("key 0 1 113 20 1 0 gridmenu_key 1 2")
	h.eq(#calls, 0)
end)

h.test("cancel drops the GUI's chosen command; unknown input is ignored", function()
	calls = {}
	Input.Handle("cancel")
	Input.Handle("nonsense 1 2")
	h.eq(#calls, 1)
	h.eq(calls[1].name, "SetActiveCommand")
end)

h.test("a failing line is reported and the next still runs", function()
	calls = {}
	Input.HandleAll({ "press x y z", "press 1 2 1" })
	h.eq(#calls, 1)
	h.eq(calls[1].name, "MousePress")
	h.eq(echoed:match("^%[bar%-web UI%] input press x y z"), "[bar-web UI] input press x y z")
end)

h.test("a key's text reaches BAR's TextInput as UTF-8; a word that is not hex is ignored", function()
	local texts = {}
	TextInput = function(text)
		texts[#texts + 1] = text
	end
	Input.Handle("text 68c3a9")
	Input.Handle("text 20")
	Input.Handle("text xyz")
	Input.Handle("text 6")
	Input.Handle("text")
	h.eq(table.concat(texts, "|"), "hé| ")
	TextInput = nil
end)

h.done()
