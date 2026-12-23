local h = dofile("tests/unit/barui-lua/harness.lua")
local Rest = h.load("rest.lua")

local clock, frame = 0, 100
local function newRest()
	clock, frame = 0, 100
	local rest = Rest.New(function()
		return clock
	end, function(started)
		return clock - started
	end, function()
		return frame
	end)
	rest.Resting() -- sees the first frame
	return rest
end

h.test("LuaUI rests once the simulation has stood still for half a second", function()
	local rest = newRest()
	clock = 499
	h.eq(rest.Resting(), false)
	clock = 500
	h.eq(rest.Resting(), true)
end)

h.test("a new frame ends the rest at once", function()
	local rest = newRest()
	clock, frame = 1000, 101
	h.eq(rest.Resting(), false)
end)

h.test("a stir ends the rest for half a second", function()
	local rest = newRest()
	clock = 1000
	rest.Stir()
	h.eq(rest.Resting(), false)
	clock = 1500
	h.eq(rest.Resting(), true)
end)

h.done()
