local h = dofile("tests/unit/barui-lua/harness.lua")
local Budget = h.load("budget.lua")

local ADMITTED = { ["gui_a.lua"] = { ms = 1, bytes = 100 } }

h.test("a panel's draws are counted with their time, the largest size and the draws over its size", function()
	local keeper = Budget.New(ADMITTED)
	Budget.Add(keeper, "gui_a.lua", 0.5, 80)
	Budget.Add(keeper, "gui_a.lua", 1.5, 120)
	Budget.Add(keeper, "gui_a.lua", 0.25, 90)
	h.eq(Budget.Text(keeper, {}), "T gui_a.lua 3 2.25 1.5 120 1 100 1")
end)

h.test("refused calls follow, by panel and call", function()
	local keeper = Budget.New(ADMITTED)
	local text = Budget.Text(keeper, { ["gui_a.lua"] = { UseShader = 2, DepthTest = 1 } })
	h.eq(text, "W gui_a.lua DepthTest 1\nW gui_a.lua UseShader 2")
end)

h.done()
