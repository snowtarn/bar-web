local h = dofile("tests/unit/barui-lua/harness.lua")
local Standins = h.load("standins.lua")

h.test("a top bar without its buttons gets their answers: no quit screen, no buttons", function()
	local wg = { topbar = {} }
	Standins.NoButtons(wg)
	h.eq(wg.topbar.showingQuit(), nil)
	h.eq(wg.topbar.buttonAt(10, 10), nil)
	h.eq(wg.topbar.getShowButtons(), false)
	h.eq(wg.topbar.getAutoHideButtons(), false)
end)

h.test("a name the top bar or its buttons already set is left alone", function()
	local quitting = function()
		return true
	end
	local wg = { topbar = { showingQuit = quitting } }
	Standins.NoButtons(wg)
	h.eq(wg.topbar.showingQuit, quitting)
end)

h.test("without a top bar there is nothing to stand in for", function()
	local wg = {}
	Standins.NoButtons(wg)
	h.eq(wg.topbar, nil)
end)

h.test("the stand-ins are left out where the buttons are admitted", function()
	local wg = { topbar = {} }
	Standins.For({ ["gui_top_bar_buttons.lua"] = { ms = 3, bytes = 30000 } })(wg)
	h.eq(wg.topbar.showingQuit, nil)
	Standins.For({ ["gui_chat.lua"] = { ms = 3, bytes = 60000 } })(wg)
	h.eq(wg.topbar.showingQuit(), nil)
end)

h.done()
